const pathOnly = (value) => {
  const path = String(value || '/').split(/[?#]/, 1)[0];
  return path || '/';
};

// A signed-out storefront visitor is expected to receive 401 from this
// session probe. CustomerAuthProvider catches it and displays the guest state.
export function shouldCaptureApiError(path, status) {
  const pathname = pathOnly(path);
  if (pathname.startsWith('/analytics/')) return false;
  if (Number(status) === 401 && pathname === '/account/me') return false;
  return true;
}

// Keep useful route context while stripping query strings and customer/order IDs.
export function safeApiPath(path) {
  const parts = pathOnly(path).split('/');
  return parts.map((segment, index) => {
    if (!segment) return segment;
    const previous = parts[index - 1] || '';
    if (previous === 'orders' && !['admin', 'track'].includes(segment)) return ':ref';
    if (previous === 'track') return ':ref';
    if (previous === 'products' && !['admin', 'featured', 'categories'].includes(segment)) return ':slug';
    if (previous === 'journal') return ':slug';
    if (/^[a-f0-9]{24}$/i.test(segment) || /^\\d+$/.test(segment)) return ':id';
    if (segment.includes('@') || /%40/i.test(segment)) return ':value';
    return /^[A-Za-z0-9_-]{1,64}$/.test(segment) ? segment : ':value';
  }).join('/').slice(0, 180) || '/';
}
