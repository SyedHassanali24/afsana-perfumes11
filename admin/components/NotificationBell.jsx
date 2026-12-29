import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, Trash2 } from "lucide-react";
import { notificationsApi } from "../../src/services";

const POLL_MS = 20000;
const safeLink = (l) => (typeof l === "string" && /^\\/admin(\\/|$)/.test(l) ? l : "/admin");
const ago = (d) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`;
};

export default function NotificationBell() {
  const navigate = useNavigate();
  const [state, setState] = useState({ notifications: [], unread: 0, canDismiss: false });
  const [open, setOpen] = useState(false);
  const [removing, setRemoving] = useState({});
  const alive = useRef(true);

  const load = useCallback(async () => {
    try { const d = await notificationsApi.list(); if (alive.current) setState(d); } catch {}
  }, []);
  useEffect(() => {
    alive.current = true; load();
    const t = setInterval(load, POLL_MS);
    const onFocus = () => load();
    const onVisible = () => { if (document.visibilityState === "visible") load(); };
    window.addEventListener("focus", onFocus); document.addEventListener("visibilitychange", onVisible);
    return () => { alive.current = false; clearInterval(t); window.removeEventListener("focus", onFocus); document.removeEventListener("visibilitychange", onVisible); };
  }, [load]);

  const go = async (n) => {
    setOpen(false);
    if (!n.read) { try { await notificationsApi.markRead(n.id); } catch {} load(); }
    navigate(safeLink(n.link));
  };
  const readAll = async () => { try { await notificationsApi.readAll(); } catch {} load(); };
  const remove = async (event, n) => {
    event.stopPropagation();
    setRemoving((current) => ({ ...current, [n.id]: true }));
    try { await notificationsApi.dismiss(n.id); await load(); }
    catch { /* keep the notification visible if the server rejects removal */ }
    finally { setRemoving((current) => ({ ...current, [n.id]: false })); }
  };

  return (
    <div className="relative">
      <button type="button" onClick={() => { setOpen((o) => !o); if (!open) load(); }} className="admin-topbar-icon relative p-2.5 rounded-xl transition-colors" aria-label={state.unread ? `Notifications, ${state.unread} unread` : "Notifications"} aria-expanded={open}>
        <Bell className="w-4.5 h-4.5" />
        {state.unread > 0 && <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#9b3f3f] text-white text-[10px] leading-4 text-center">{state.unread > 9 ? "9+" : state.unread}</span>}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className="absolute right-0 mt-2 w-80 max-w-[90vw] z-50 rounded-2xl border border-border bg-surface shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <p className="text-sm font-medium text-ink">Notifications</p>
              {state.unread > 0 && <button type="button" onClick={readAll} className="text-xs text-[var(--primary)] hover:text-ink hover:underline">Mark all read</button>}
            </div>
            <ul className="max-h-96 overflow-y-auto">
              {!state.notifications.length && <li className="px-4 py-6 text-sm text-ink-muted text-center">No notifications to show.</li>}
              {state.notifications.map((n) => (
                <li key={n.id} className={`flex items-stretch gap-1 px-2 border-b border-border hover:bg-bg ${n.read ? "" : "bg-[var(--primary)]/10"}`}>
                  <button type="button" onClick={() => go(n)} className="min-w-0 flex-1 text-left px-2 py-3">
                    <p className="text-sm text-ink break-words">{n.title}</p>
                    {n.body && <p className="text-xs text-ink-muted mt-0.5 break-words">{n.body}</p>}
                    <p className="text-[11px] text-ink-muted mt-1">{ago(n.createdAt)}{n.read ? " · Read" : " · Unread"}</p>
                  </button>
                  {state.canDismiss && (
                    <button type="button" onClick={(event) => remove(event, n)} disabled={!!removing[n.id]} className="self-center shrink-0 p-2 rounded-lg text-ink-muted hover:text-[#9b3f3f] hover:bg-[#9b3f3f]/10 disabled:opacity-50" aria-label={`Remove notification: ${n.title}`} title="Remove from my notifications">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
            {state.canDismiss && state.notifications.length > 0 && <p className="px-4 py-2 text-[10px] text-ink-muted border-t border-border">Remove hides a notification from your admin view only.</p>}
          </div>
        </>
      )}
    </div>
  );
}
