import { useEffect, useRef } from 'react';
import useApi from '../hooks/useApi';
import { cmsPublicApi } from '../services';
import {
  clearApiCache,
  CMS_CONTENT_CHANGED_EVENT,
  CMS_CONTENT_CHANGED_CHANNEL,
  CMS_CONTENT_CHANGED_STORAGE_KEY,
} from '../services/api';

// Broadcast updates between same-origin tabs instead of polling every second.
export default function useCmsPublicContent() {
  const state = useApi(() => cmsPublicApi.content(), []);
  const reloadRef = useRef(state.reload);
  reloadRef.current = state.reload;

  useEffect(() => {
    let refreshTimer = null;
    let channel = null;
    const refresh = () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(() => {
        clearApiCache();
        reloadRef.current();
        refreshTimer = null;
      }, 100);
    };
    const onStorage = (event) => {
      if (event.key === CMS_CONTENT_CHANGED_STORAGE_KEY) refresh();
    };
    const onMessage = (event) => {
      if (event.data?.type === 'cms-content-changed') refresh();
    };

    window.addEventListener(CMS_CONTENT_CHANGED_EVENT, refresh);
    window.addEventListener('storage', onStorage);
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(CMS_CONTENT_CHANGED_CHANNEL);
        channel.addEventListener('message', onMessage);
      }
    } catch { /* the storage event remains a fallback */ }

    return () => {
      window.removeEventListener(CMS_CONTENT_CHANGED_EVENT, refresh);
      window.removeEventListener('storage', onStorage);
      if (refreshTimer) window.clearTimeout(refreshTimer);
      if (channel) {
        channel.removeEventListener('message', onMessage);
        channel.close();
      }
    };
  }, []);

  return state;
}
