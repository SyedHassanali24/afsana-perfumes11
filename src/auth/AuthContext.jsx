import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authApi } from '../services';
import { clearApiCache } from '../services/api';
import { can as canFn } from './permissions';
import { clearOfflineAccount, invalidateOfflineAuthSnapshot, isAdminPwaRuntime, loadOfflineAuthSnapshot, saveOfflineAuthSnapshot, setActiveOfflineUser } from '../offline/adminOfflineStore';
import { syncPendingOfflineMutations } from '../offline/adminOfflineSync';

const AuthContext = createContext(null);

const DEMO_ADMIN = import.meta.env.BASE_URL !== '/';
const DEMO_SESSION_KEY = 'afsana_demo_admin_v1';
const DEMO_USER = { id: 'demo-admin', email: 'demo@afsana.local', name: 'Afsana Demo Admin', role: 'owner' };
const DEMO_PERMISSIONS = { unrestricted: true, modules: {}, deniedFields: [] };
const STAFF_DEVICE_KEY = 'afsana_staff_device_v1';

function getStaffDeviceId() {
  try {
    let id = localStorage.getItem(STAFF_DEVICE_KEY);
    if (id && /^[a-f0-9-]{20,128}$/i.test(id)) return id;
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    id = Array.from(bytes, (v) => v.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(STAFF_DEVICE_KEY, id);
    return id;
  } catch {
    return 'temporary-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }
}

// status: 'loading' (checking session) | 'authed' | 'guest'
export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null, permissions: null, mustChangePassword: false, isOffline: false });
  // Prevent an older /auth/me request from restoring an identity after logout or account switch.
  const authTransitionRef = useRef(0);
  const currentAuthAccountRef = useRef(null);

  const refresh = useCallback(async () => {
    const transition = authTransitionRef.current;
    if (DEMO_ADMIN && localStorage.getItem(DEMO_SESSION_KEY) === '1') {
      setState({ status: 'authed', user: DEMO_USER, permissions: DEMO_PERMISSIONS, mustChangePassword: false });
      return;
    }
    try {
      const { user, permissions, mustChangePassword } = await authApi.me();
      if (transition !== authTransitionRef.current) return;
      const accountId = String(user?.id || user?._id || '');
      if (isAdminPwaRuntime()) {
        if (mustChangePassword) {
          await clearOfflineAccount().catch(() => {});
          if (transition !== authTransitionRef.current) return;
          if (accountId) await clearOfflineAccount(accountId).catch(() => {});
          if (transition !== authTransitionRef.current) return;
          setActiveOfflineUser(null);
        } else {
          setActiveOfflineUser(accountId);
          await saveOfflineAuthSnapshot({ user, permissions, mustChangePassword: false }).catch(() => {});
          if (transition !== authTransitionRef.current) {
            // If this stale refresh wrote after logout/switch, remove its cache unless a newer refresh has authenticated the same account.
            if (currentAuthAccountRef.current !== accountId) await clearOfflineAccount(accountId).catch(() => {});
            return;
          }
        }
      }
      if (transition !== authTransitionRef.current) return;
      currentAuthAccountRef.current = mustChangePassword ? null : accountId;
      setState({ status: 'authed', user, permissions, mustChangePassword: !!mustChangePassword, isOffline: false });
      if (isAdminPwaRuntime() && !mustChangePassword && accountId) {
        void syncPendingOfflineMutations(accountId).catch(() => {});
      }
    } catch (error) {
      if (transition !== authTransitionRef.current) return;
      if (isAdminPwaRuntime() && (typeof navigator !== 'undefined' && navigator.onLine === false || error?.code === 'NETWORK')) {
        const snapshot = await loadOfflineAuthSnapshot().catch(() => null);
        if (transition !== authTransitionRef.current) return;
        if (snapshot) {
          currentAuthAccountRef.current = snapshot.accountId;
          setActiveOfflineUser(snapshot.accountId);
          setState({
            status: 'authed',
            user: snapshot.user,
            permissions: snapshot.permissions,
            mustChangePassword: false,
            isOffline: true,
          });
          return;
        }
      }
      if (isAdminPwaRuntime()) {
        if (error?.status === 401) await invalidateOfflineAuthSnapshot().catch(() => {});
        if (error?.status === 403) await clearOfflineAccount().catch(() => {});
        setActiveOfflineUser(null);
      }
      clearApiCache();
      setState({ status: 'guest', user: null, permissions: null, mustChangePassword: false, isOffline: false });
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // Any API call that comes back 401 anywhere in the app -> back to login.
  useEffect(() => {
    const onUnauthorized = () => {
      authTransitionRef.current += 1;
      currentAuthAccountRef.current = null;
      clearApiCache();
      if (isAdminPwaRuntime()) void invalidateOfflineAuthSnapshot().finally(() => setActiveOfflineUser(null));
      setState({ status: 'guest', user: null, permissions: null, mustChangePassword: false, isOffline: false });
    };
    const onMustChange = () => {
      authTransitionRef.current += 1;
      currentAuthAccountRef.current = null;
      if (isAdminPwaRuntime()) void clearOfflineAccount().finally(() => setActiveOfflineUser(null));
      setState((s) => ({ ...s, mustChangePassword: true, isOffline: false }));
    };
    const onOnline = () => {
      if (isAdminPwaRuntime()) void refresh();
    };
    window.addEventListener('afsana:unauthorized', onUnauthorized);
    window.addEventListener('afsana:must-change-password', onMustChange);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('afsana:unauthorized', onUnauthorized);
      window.removeEventListener('afsana:must-change-password', onMustChange);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const login = useCallback(async (email, password, turnstileToken) => {
    authTransitionRef.current += 1;
    currentAuthAccountRef.current = null;
    clearApiCache();
    if (isAdminPwaRuntime()) {
      // Pause use of the previous local identity during sign-in, but retain its
      // queued operations until the newly authenticated account is known.
      // saveOfflineAuthSnapshot removes the prior account only when identity changes.
      setActiveOfflineUser(null);
    }
    if (DEMO_ADMIN && email.toLowerCase() === DEMO_USER.email && password === 'AfsanaDemo123!') {
      localStorage.setItem(DEMO_SESSION_KEY, '1');
      setState({ status: 'authed', user: DEMO_USER, permissions: DEMO_PERMISSIONS, mustChangePassword: false });
      return { demo: true };
    }
    const result = await authApi.login(email, password, getStaffDeviceId(), turnstileToken);
    if (result?.requiresTwoFactor) return result;
    await refresh();
    return result;
  }, [refresh]);

  const completeTwoFactor = useCallback(async (email, challengeId, otp, turnstileToken) => {
    authTransitionRef.current += 1;
    currentAuthAccountRef.current = null;
    clearApiCache();
    await authApi.verifyLoginOtp(email, challengeId, otp, getStaffDeviceId(), turnstileToken);
    await refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    authTransitionRef.current += 1;
    currentAuthAccountRef.current = null;
    clearApiCache();
    if (DEMO_ADMIN) localStorage.removeItem(DEMO_SESSION_KEY);
    try { await authApi.logout(); } catch { /* local sign-out must still work offline */ }
    if (isAdminPwaRuntime()) {
      await clearOfflineAccount().catch(() => {});
      setActiveOfflineUser(null);
    }
    clearApiCache();
    setState({ status: 'guest', user: null, permissions: null, mustChangePassword: false, isOffline: false });
  }, []);

  const value = useMemo(() => ({
    ...state,
    login, completeTwoFactor, logout, refresh,
    can: (key) => canFn(state.permissions, key),
  }), [state, login, completeTwoFactor, logout, refresh]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
