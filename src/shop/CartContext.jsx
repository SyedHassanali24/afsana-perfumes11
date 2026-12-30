import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useCustomer } from '../customer/CustomerAuthContext';
import { cartApi } from '../services';
import { addItem, setQuantity, removeItem, countItems } from './cartLogic';
import { sendAnalyticsEvent } from './trafficTracking';

// Guest cart lives in localStorage ({variantId, quantity} only). A signed-in shopper's cart lives on the server;
// on login the guest cart is merged into it once. Must be rendered INSIDE <CustomerAuthProvider>.
const KEY = 'afsana_cart_v1';
const MERGE_KEY = 'afsana_cart_merge_key_v1';
const EMPTY = { items: [], couponCode: '' };
const newMergeKey = () => {
  try { if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID(); } catch {}
  return `merge-${Date.now()}-${Math.random().toString(36).slice(2)}`;
};
const getMergeKey = () => {
  try {
    const saved = localStorage.getItem(MERGE_KEY) || '';
    if (/^[A-Za-z0-9._:-]{12,128}$/.test(saved)) return saved;
    const key = newMergeKey();
    localStorage.setItem(MERGE_KEY, key);
    return key;
  } catch { return newMergeKey(); }
};
const clearMergeKey = () => { try { localStorage.removeItem(MERGE_KEY); } catch {} };
const readLocal = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '{}'); return { items: Array.isArray(v.items) ? v.items : [], couponCode: v.couponCode || '' }; } catch { return EMPTY; } };
const writeLocal = (s) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode: cart just won't persist */ } };

const Ctx = createContext(null);
export function CartProvider({ children }) {
  const { status } = useCustomer();
  const [state, setState] = useState(readLocal);
  const [serverReady, setServerReady] = useState(false);
  const wasAuthed = useRef(false);
  const lastSaved = useRef('');
  const latestSignature = useRef('');
  const saveQueue = useRef(Promise.resolve());

  useEffect(() => {
    if (status === 'authed' && !wasAuthed.current) {
      let active = true;
      let retryTimer = null;
      let retryAttempt = 0;
      const mergeKey = getMergeKey();
      const merge = async () => {
        if (!active) return;
        try {
          const local = readLocal();
          const r = await cartApi.merge({ items: local.items, couponCode: local.couponCode, mergeKey });
          if (!active) return;
          const next = { items: r.items || [], couponCode: r.couponCode || '' };
          wasAuthed.current = true;
          lastSaved.current = JSON.stringify(next);
          writeLocal(EMPTY);
          clearMergeKey();
          setState(next);
          setServerReady(true);
        } catch {
          // The same persisted merge key makes retries safe even when the server
          // committed the merge but the response was lost.
          if (!active) return;
          retryAttempt += 1;
          const delay = Math.min(30000, 1500 * (2 ** Math.min(retryAttempt - 1, 4)));
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            merge();
          }, delay);
        }
      };
      merge();
      return () => {
        active = false;
        if (retryTimer !== null) window.clearTimeout(retryTimer);
      };
    }
    if (status === 'guest' && wasAuthed.current) {
      wasAuthed.current = false;
      setServerReady(false);
      lastSaved.current = '';
      writeLocal(EMPTY);
      clearMergeKey();
      setState(EMPTY);
    }
    return undefined;
  }, [status]);

  const sig = JSON.stringify(state);
  latestSignature.current = sig;
  useEffect(() => {
    if (status === 'guest') { writeLocal(state); return undefined; }
    if (status !== 'authed' || !serverReady || sig === lastSaved.current) return undefined;

    let active = true;
    let retryTimer = null;
    let retryAttempt = 0;
    const payload = { items: state.items, couponCode: state.couponCode };
    const save = async () => {
      if (!active) return;
      try {
        await cartApi.save(payload);
        // Only acknowledge this snapshot after the server confirms it was saved.
        lastSaved.current = sig;
        retryAttempt = 0;
      } catch {
        // A newer cart snapshot will be queued by its own effect. Retry only
        // while this snapshot is still the latest one to avoid stale overwrites.
        if (!active || latestSignature.current !== sig) return;
        retryAttempt += 1;
        const delay = Math.min(30000, 1500 * (2 ** Math.min(retryAttempt - 1, 4)));
        retryTimer = window.setTimeout(() => {
          retryTimer = null;
          if (!active || latestSignature.current !== sig) return;
          saveQueue.current = saveQueue.current.catch(() => {}).then(save);
        }, delay);
      }
    };

    const debounceTimer = window.setTimeout(() => {
      // Serialize writes so a slow older request cannot finish after and replace
      // a newer cart snapshot on the server.
      saveQueue.current = saveQueue.current.catch(() => {}).then(save);
    }, 600);

    return () => {
      active = false;
      window.clearTimeout(debounceTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, status, serverReady]);

  const add = useCallback((variantId, qty = 1, product = {}) => {
    sendAnalyticsEvent('add_to_cart', { productId: String(product.productId || variantId), productName: product.productName || '', productSlug: product.productSlug || '', category: product.category || '', productPrice: Number(product.productPrice) || 0, quantity: Math.max(1, Number(qty) || 1) });
    setState((s) => ({ ...s, items: addItem(s.items, variantId, qty) }));
  }, []);
  const setQty = useCallback((variantId, qty) => setState((s) => ({ ...s, items: setQuantity(s.items, variantId, qty) })), []);
  const remove = useCallback((variantId) => { sendAnalyticsEvent('remove_from_cart', { productId: String(variantId) }); setState((s) => ({ ...s, items: removeItem(s.items, variantId) })); }, []);
  const setCoupon = useCallback((code) => setState((s) => ({ ...s, couponCode: (code || '').trim().toUpperCase() })), []);
  const clear = useCallback(() => setState(EMPTY), []);

  const value = useMemo(() => ({ items: state.items, couponCode: state.couponCode, count: countItems(state.items), add, setQty, remove, setCoupon, clear }), [state, add, setQty, remove, setCoupon, clear]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useCart must be used inside <CartProvider>');
  return c;
}
