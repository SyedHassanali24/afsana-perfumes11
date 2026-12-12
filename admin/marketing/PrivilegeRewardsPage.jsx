import { useCallback, useEffect, useRef, useState } from 'react';
import { Gift, RefreshCw, Search, ShieldCheck, Ticket, Users, X } from 'lucide-react';
import { useAuth } from '../../src/auth/AuthContext';
import { purchaseRewardApi } from '../../src/services';

const money = (value) => 'PKR ' + Number(value || 0).toLocaleString('en-PK');
const date = (value) => value ? new Date(value).toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const STATUS = ['Unclaimed', 'Active', 'Redeemed', 'Expired', 'Revoked'];
const statusStyle = {
  Unclaimed: 'bg-slate-100 text-slate-700',
  Active: 'bg-emerald-50 text-emerald-700',
  Redeemed: 'bg-violet-50 text-violet-700',
  Expired: 'bg-amber-50 text-amber-700',
  Revoked: 'bg-rose-50 text-rose-700',
};

function Metric({ label, value, icon: Icon, hint }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</span>
        <Icon className="h-4 w-4 text-[#8b6b3f]" />
      </div>
      <p className="mt-3 text-3xl font-semibold tracking-tight text-slate-900">{value ?? '—'}</p>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

export default function PrivilegeRewardsPage() {
  const { can } = useAuth();
  const canIssue = can('coupons.create');
  const canRevoke = can('coupons.edit');
  const requestSequence = useRef(0);
  const [summary, setSummary] = useState(null);
  const [rows, setRows] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0 });
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [status, setStatus] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [reason, setReason] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(async (page = 1) => {
    const requestId = ++requestSequence.current;
    setBusy(true);
    setError('');
    try {
      const [nextSummary, list] = await Promise.all([
        purchaseRewardApi.adminSummary(),
        purchaseRewardApi.adminList({ q: debouncedQuery, status, page, limit: 20 }),
      ]);
      // A slower earlier search must never overwrite the latest filter/page.
      if (requestId !== requestSequence.current) return;
      setSummary(nextSummary);
      setRows(list.rewards || []);
      setPagination(list.pagination || { page: 1, pages: 1, total: 0 });
    } catch (err) {
      if (requestId === requestSequence.current) setError(err.message || 'Could not load privilege rewards.');
    } finally {
      if (requestId === requestSequence.current) setBusy(false);
    }
  }, [debouncedQuery, status]);

  useEffect(() => {
    load(1);
    return () => { requestSequence.current += 1; };
  }, [load]);

  const issue = async (event) => {
    event.preventDefault();
    if (!canIssue || busy) return;
    setMessage('');
    setError('');
    setBusy(true);
    try {
      await purchaseRewardApi.adminIssue(orderNumber.trim().toUpperCase());
      setOrderNumber('');
      setMessage('Reward issued for the delivered order.');
      await load(1);
    } catch (err) {
      setError(err.message || 'Could not issue reward.');
      setBusy(false);
    }
  };

  const revoke = async (event) => {
    event.preventDefault();
    if (!canRevoke || !revokeTarget || busy) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      await purchaseRewardApi.adminRevoke(revokeTarget.id, reason.trim());
      setRevokeTarget(null);
      setReason('');
      setMessage('Reward revoked and its coupon codes disabled.');
      await load(pagination.page);
    } catch (err) {
      setError(err.message || 'Could not revoke reward.');
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#8b6b3f]">AFSANA loyalty</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Privilege Card Manager</h1>
          <p className="mt-1 text-sm text-slate-500">Purchase-linked rewards, activations and one-time coupon redemptions.</p>
        </div>
        <button
          type="button"
          onClick={() => load(pagination.page)}
          disabled={busy}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={'h-4 w-4 ' + (busy ? 'animate-spin' : '')} />Refresh
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{message}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Metric label="QR visits" value={summary?.qrVisits} icon={Gift} hint="Privilege page views (180-day analytics window)" />
        <Metric label="Unique visitors" value={summary?.uniqueQrVisitors} icon={Users} hint="Distinct anonymous visitors" />
        <Metric label="All rewards" value={summary?.total} icon={Ticket} hint="One record per eligible order" />
        <Metric label="Unclaimed" value={summary?.unclaimed} icon={Ticket} hint="Issued, waiting for activation" />
        <Metric label="Activated" value={summary?.activated} icon={ShieldCheck} hint="Verified by email OTP" />
        <Metric label="Active" value={summary?.active} icon={ShieldCheck} hint="Reward countdown is running" />
        <Metric label="Redeemed" value={summary?.redeemed} icon={Users} hint="One-time discount consumed" />
        <Metric label="Activation rate" value={summary ? summary.activationRate + '%' : '—'} icon={Gift} hint="Verified rewards / issued rewards" />
      </div>

      {canIssue && (
        <form onSubmit={issue} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1">
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Issue reward manually for a delivered order</span>
            <input
              value={orderNumber}
              onChange={(event) => setOrderNumber(event.target.value)}
              placeholder="AFS-000123"
              autoComplete="off"
              className="h-11 w-full rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-[#9b805a]"
            />
          </label>
          <button
            disabled={busy || orderNumber.trim().length < 6}
            className="h-11 rounded-xl bg-[#211b24] px-5 text-xs font-bold uppercase tracking-wider text-[#f2e7d3] hover:bg-[#403244] disabled:opacity-50"
          >
            Issue reward
          </button>
        </form>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-semibold text-slate-900">Reward records</h2>
            <p className="mt-1 text-xs text-slate-500">{pagination.total || 0} purchase-linked records</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search order or coupon"
                className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-[#9b805a] sm:w-56"
              />
            </label>
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
              className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700"
            >
              <option value="">All statuses</option>
              {STATUS.map((value) => <option key={value}>{value}</option>)}
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="bg-slate-50 text-[10px] uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3">Order / Customer</th>
                <th className="px-4 py-3">Reward</th>
                <th className="px-4 py-3">Coupon codes</th>
                <th className="px-4 py-3">Cycle</th>
                <th className="px-4 py-3">Order value</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => (
                <tr key={row.id} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-4">
                    <p className="font-semibold text-slate-900">{row.orderNumber}</p>
                    <p className="mt-1 text-xs text-slate-600">{row.customer?.name || 'Customer'}</p>
                    <p className="text-xs text-slate-400">{row.customer?.email || row.customer?.phone || '—'}</p>
                  </td>
                  <td className="px-4 py-4">
                    <span className={'inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold ' + (statusStyle[row.status] || statusStyle.Unclaimed)}>{row.status}</span>
                    <p className="mt-2 text-[11px] text-slate-500">Issued {date(row.issuedAt)}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="font-mono text-xs text-slate-700">{row.coupon30Code || 'Pending activation'}</p>
                    <p className="mt-1 font-mono text-xs text-slate-500">{row.coupon15Code || ''}</p>
                  </td>
                  <td className="px-4 py-4">
                    <p className="text-xs text-slate-700">{row.activatedAt ? date(row.activatedAt) : 'Not activated'}</p>
                    <p className="mt-1 text-xs text-slate-400">Expires {date(row.expiresAt)}</p>
                  </td>
                  <td className="px-4 py-4 text-xs font-medium text-slate-700">{money(row.order?.total)}</td>
                  <td className="px-4 py-4 text-right">
                    {canRevoke && ['Unclaimed', 'Active'].includes(row.status)
                      ? <button type="button" onClick={() => { setRevokeTarget(row); setReason(''); }} className="rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50">Revoke</button>
                      : <span className="text-xs text-slate-400">—</span>}
                  </td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan="6" className="px-4 py-12 text-center text-sm text-slate-500">
                    {busy ? 'Loading reward records…' : 'No reward records found.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-slate-100 px-4 py-3">
          <p className="text-xs text-slate-500">Page {pagination.page || 1} of {pagination.pages || 1}</p>
          <div className="flex gap-2">
            <button type="button" disabled={busy || pagination.page <= 1} onClick={() => load(pagination.page - 1)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40">Previous</button>
            <button type="button" disabled={busy || pagination.page >= pagination.pages} onClick={() => load(pagination.page + 1)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold disabled:opacity-40">Next</button>
          </div>
        </div>
      </section>

      {revokeTarget && canRevoke && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setRevokeTarget(null); }}
        >
          <form onSubmit={revoke} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-rose-600">Revoke reward</p>
                <h3 className="mt-1 text-lg font-semibold text-slate-900">{revokeTarget.orderNumber}</h3>
              </div>
              <button type="button" disabled={busy} onClick={() => setRevokeTarget(null)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 disabled:opacity-40" aria-label="Close"><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-3 text-sm text-slate-600">This disables both privilege coupon codes. Add a reason for the audit log.</p>
            <textarea
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Reason for revoking…"
              className="mt-4 min-h-24 w-full rounded-xl border border-slate-200 p-3 text-sm outline-none focus:border-[#9b805a]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={busy} onClick={() => setRevokeTarget(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 disabled:opacity-40">Cancel</button>
              <button disabled={busy || reason.trim().length < 3} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50">Confirm revoke</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
