import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PackageCheck, Truck, MapPin, Clock3, TicketPercent } from 'lucide-react';
import Button from '../components/Button';
import Card from '../components/Card';
import StatusPill from '../components/StatusPill';
import { Field, Input, Select } from '../components/FormFields';
import useApi from '../../src/hooks/useApi';
import { shippingApi } from '../../src/services';
import { useAuth } from '../../src/auth/AuthContext';

const STATUSES = ['Pending', 'Picked Up', 'In Transit', 'Out For Delivery', 'Delivered', 'Failed', 'Returned'];
const panel = 'rounded-2xl border border-[#263e0e]/10 bg-white p-4 sm:p-6 space-y-4 shadow-sm';
const emptyShipment = { orderId: '', courierId: '', trackingNumber: '', status: 'Pending', note: '' };
const money = (value) => `PKR ${Number(value || 0).toLocaleString('en-PK')}`;

export default function ShippingPage() {
  const { can } = useAuth();
  const { data, loading, error, reload } = useApi(() => shippingApi.admin(), []);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedOrderId = searchParams.get('orderId') || '';
  const [courier, setCourier] = useState({ name: '', trackingUrlTemplate: '' });
  const [rate, setRate] = useState({ zoneName: '', cities: '', method: 'Standard', baseRate: '250', freeAbove: '', estDays: '2–5 business days' });
  const [drafts, setDrafts] = useState({});
  const [shipment, setShipment] = useState(emptyShipment);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [problem, setProblem] = useState('');

  const activeCouriers = (data?.couriers || []).filter((item) => item.isActive);
  const selectedOrder = (data?.readyOrders || []).find((item) => String(item._id) === String(shipment.orderId));
  const selectedCourier = activeCouriers.find((item) => String(item._id) === String(shipment.courierId));

  useEffect(() => {
    if (!requestedOrderId || !data?.readyOrders) return;
    const order = data.readyOrders.find((item) => String(item._id) === String(requestedOrderId));
    if (order) {
      const tcs = (data.couriers || []).find((item) => item.isActive && /tcs/i.test(item.name || ''));
      setShipment((current) => ({ ...current, orderId: order._id, courierId: current.courierId || tcs?._id || '' }));
      setNotice(`Order ${order.orderNumber} selected automatically.`);
    } else {
      setProblem('That order is not available for a new shipment. It may already have a shipment or may not be packed yet.');
    }
    const next = new URLSearchParams(searchParams);
    next.delete('orderId');
    setSearchParams(next, { replace: true });
  }, [requestedOrderId, data?.readyOrders, data?.couriers, searchParams, setSearchParams]);

  const act = async (key, fn) => {
    setBusy(key); setNotice(''); setProblem('');
    try {
      const result = await fn();
      const sync = result && result.orderSync;
      setNotice(sync?.message || (sync?.changed?.length ? `Saved. Order status is now ${sync.changed[sync.changed.length - 1]}.` : 'Saved successfully.'));
      setDrafts({});
      await reload();
    } catch (e) {
      setProblem(e.message || 'Could not save. Please try again.');
    } finally {
      setBusy('');
    }
  };

  const addCourier = (event) => {
    event.preventDefault();
    act('courier', async () => {
      const result = await shippingApi.createCourier({ ...courier, isActive: true });
      setCourier({ name: '', trackingUrlTemplate: '' });
      return result;
    });
  };

  const createShipment = (event) => {
    event.preventDefault();
    if (!shipment.orderId) return;
    act('create-shipment', async () => {
      const result = await shippingApi.createShipment(shipment.orderId, {
        courierId: shipment.courierId || undefined,
        trackingNumber: shipment.trackingNumber.trim(),
        status: shipment.status,
        note: shipment.note.trim(),
      });
      setShipment(emptyShipment);
      return result;
    });
  };

  const addRate = (event) => {
    event.preventDefault();
    act('rate', async () => {
      const result = await shippingApi.createRate({
        ...rate,
        cities: rate.cities.split(',').map((city) => city.trim()).filter(Boolean),
        baseRate: Number(rate.baseRate),
        freeAbove: rate.freeAbove === '' ? null : Number(rate.freeAbove),
        isActive: true,
      });
      setRate({ zoneName: '', cities: '', method: 'Standard', baseRate: '250', freeAbove: '', estDays: '2–5 business days' });
      return result;
    });
  };

  const field = (label, child, hint) => <Field label={label} hint={hint}>{child}</Field>;
  const chooseOrder = (orderId) => {
    const tcs = activeCouriers.find((item) => /tcs/i.test(item.name || ''));
    setShipment((current) => ({ ...current, orderId, courierId: current.courierId || tcs?._id || '' }));
  };

  const metrics = [
    { label: 'Active couriers', value: activeCouriers.length, icon: Truck, tone: 'text-[#476d38]', bg: 'bg-[#eaf2e6]' },
    { label: 'Delivery rates', value: (data?.rates || []).filter((item) => item.isActive).length, icon: MapPin, tone: 'text-[#4b658b]', bg: 'bg-[#eaf0f8]' },
    { label: 'In transit', value: (data?.shipments || []).filter((item) => ['Picked Up', 'In Transit', 'Out For Delivery'].includes(item.status)).length, icon: PackageCheck, tone: 'text-[#8a6a2f]', bg: 'bg-[#fbf1dc]' },
    { label: 'Delivered', value: (data?.shipments || []).filter((item) => item.status === 'Delivered').length, icon: Clock3, tone: 'text-[#6f5a89]', bg: 'bg-[#f1ebf7]' },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      <header className="space-y-1">
        <h1 className="font-display text-2xl text-[#182308]">Shipping & order management</h1>
        <p className="text-sm text-[#5f654f]">Create shipments, add courier tracking numbers and manage delivery charges.</p>
      </header>

      {(notice || problem || error) && (
        <div role={problem || error ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${problem || error ? 'bg-[#f7e7e5] text-[#9b3f3f]' : 'bg-[#eaf2e6] text-[#3d6b3d]'}`}>
          {problem || error?.message || notice}
          {error && <button type="button" className="ml-2 underline" onClick={reload}>Retry</button>}
        </div>
      )}

      <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
        {metrics.map((item) => {
          const Icon = item.icon;
          return <Card key={item.label} className="border border-[#263e0e]/10 bg-white shadow-sm" padded>
            <div className="flex items-center gap-3">
              <span className={`rounded-xl p-2.5 ${item.bg} ${item.tone}`}><Icon className="w-5 h-5" /></span>
              <div><p className="text-xs text-[#5f654f]">{item.label}</p><p className="font-display text-xl sm:text-2xl text-[#182308]">{item.value}</p></div>
            </div>
          </Card>;
        })}
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className={panel}>
          <div className="flex items-center gap-2"><Truck className="w-5 h-5 text-[#748e40]" /><h2 className="font-display text-xl text-[#182308]">Courier partners</h2></div>
          {loading ? <p className="text-sm text-[#5f654f]">Loading couriers…</p> : (
            <div className="space-y-3">
              {(data?.couriers || []).length === 0 && <p className="text-sm text-[#5f654f]">No couriers added yet.</p>}
              {(data?.couriers || []).map((item) => (
                <div key={item._id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-[#faf8f4] p-3">
                  <div className="min-w-0"><p className="text-sm font-semibold text-[#182308]">{item.name}{!item.isActive && ' · Inactive'}</p>
                    <p className="text-xs text-[#5f654f] break-all mt-1">{item.trackingUrlTemplate || 'Tracking link not configured'} · {item.apiStatus || 'Manual tracking'}</p>
                  </div>
                  {can('shipping.edit') && <Button size="sm" variant="secondary" onClick={() => act(item._id, () => shippingApi.updateCourier(item._id, { isActive: !item.isActive }))}>{item.isActive ? 'Deactivate' : 'Activate'}</Button>}
                </div>
              ))}
            </div>
          )}
          {can('shipping.create') && <form onSubmit={addCourier} className="border-t border-[#263e0e]/10 pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#182308]">Add courier</h3>
            {field('Courier name', <Input required minLength={2} maxLength={100} value={courier.name} onChange={(event) => setCourier({ ...courier, name: event.target.value })} placeholder="e.g. TCS Express" />)}
            {field('Tracking link template', <Input value={courier.trackingUrlTemplate} onChange={(event) => setCourier({ ...courier, trackingUrlTemplate: event.target.value })} placeholder="https://courier.example/track/{trackingNumber}" />, 'Optional. Use an HTTPS link containing {trackingNumber}.')}
            <Button disabled={busy === 'courier'}>{busy === 'courier' ? 'Saving…' : 'Add courier'}</Button>
          </form>}
        </section>

        <section className={panel}>
          <div className="flex items-center gap-2"><MapPin className="w-5 h-5 text-[#748e40]" /><h2 className="font-display text-xl text-[#182308]">Delivery zones & rates</h2></div>
          {(data?.rates || []).length === 0 && <p className="text-sm text-[#5f654f]">No delivery rates configured yet.</p>}
          <div className="space-y-3">
            {(data?.rates || []).map((item) => (
              <div key={item._id} className="rounded-xl bg-[#faf8f4] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2"><p className="text-sm font-semibold text-[#182308]">{item.zone?.name || 'Delivery zone'} · {item.method}</p><p className="text-sm font-semibold text-[#182308]">{money(item.baseRate)}</p></div>
                <p className="text-xs text-[#5f654f] mt-1">{(item.zone?.cities || []).join(', ') || 'Cities not specified'} · {item.estDays || 'ETA not set'}{item.freeAbove != null ? ` · Free above ${money(item.freeAbove)}` : ''}{!item.isActive ? ' · Inactive' : ''}</p>
                {can('shipping.edit') && <button type="button" className="text-xs text-[#748e40] underline mt-2" onClick={() => act(item._id, () => shippingApi.updateRate(item._id, { isActive: !item.isActive }))}>{item.isActive ? 'Deactivate rate' : 'Activate rate'}</button>}
              </div>
            ))}
          </div>
          {can('shipping.create') && <form onSubmit={addRate} className="border-t border-[#263e0e]/10 pt-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#182308]">Add delivery rate</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              {field('Zone name', <Input required value={rate.zoneName} onChange={(event) => setRate({ ...rate, zoneName: event.target.value })} placeholder="Karachi" />)}
              {field('Delivery method', <Input required value={rate.method} onChange={(event) => setRate({ ...rate, method: event.target.value })} />)}
              {field('Cities', <Input value={rate.cities} onChange={(event) => setRate({ ...rate, cities: event.target.value })} placeholder="Karachi, Hyderabad" />, 'Separate multiple cities with commas.')}
              {field('Base fee (PKR)', <Input type="number" min="0" required value={rate.baseRate} onChange={(event) => setRate({ ...rate, baseRate: event.target.value })} />)}
              {field('Free delivery above (PKR)', <Input type="number" min="0" value={rate.freeAbove} onChange={(event) => setRate({ ...rate, freeAbove: event.target.value })} placeholder="Optional" />)}
              {field('Estimated delivery', <Input value={rate.estDays} onChange={(event) => setRate({ ...rate, estDays: event.target.value })} />)}
            </div>
            <Button disabled={busy === 'rate'}>{busy === 'rate' ? 'Saving…' : 'Add delivery rate'}</Button>
          </form>}
        </section>
      </div>

      {can('shipping.create') && <section className={panel}>
        <div className="flex items-center gap-2"><PackageCheck className="w-5 h-5 text-[#748e40]" /><h2 className="font-display text-xl text-[#182308]">Create shipment</h2></div>
        <p className="text-sm text-[#5f654f]">Select an order once. Its order number and customer details are linked automatically to the shipment.</p>
        {loading ? <p className="text-sm text-[#5f654f]">Loading ready orders…</p> : !(data?.readyOrders || []).length ? <p className="rounded-xl bg-[#faf8f4] px-4 py-3 text-sm text-[#5f654f]">No orders are ready for a new shipment. Confirm and pack an order first.</p> : (
          <form onSubmit={createShipment} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {field('Order', <Select required value={shipment.orderId} onChange={(event) => chooseOrder(event.target.value)}>
                <option value="">Select order number</option>
                {(data?.readyOrders || []).map((item) => <option key={item._id} value={item._id}>{item.orderNumber} · {item.customer?.name || 'Customer'} · {item.status}</option>)}
              </Select>, 'The system stores the order reference automatically; you do not need to type it again.')}
              {field('Courier', <Select value={shipment.courierId} onChange={(event) => setShipment({ ...shipment, courierId: event.target.value })}>
                <option value="">Select courier</option>
                {activeCouriers.map((item) => <option key={item._id} value={item._id}>{item.name}</option>)}
              </Select>)}
              {field(selectedCourier && /tcs/i.test(selectedCourier.name) ? 'TCS consignment / tracking number' : 'Courier tracking number', <Input value={shipment.trackingNumber} onChange={(event) => setShipment({ ...shipment, trackingNumber: event.target.value })} placeholder="Enter courier AWB / tracking number when issued" />, 'Enter the number issued by the courier. It is saved against the selected order.')}
              {field('Initial shipment status', <Select value={shipment.status} onChange={(event) => setShipment({ ...shipment, status: event.target.value })}>{STATUSES.map((status) => <option key={status}>{status}</option>)}</Select>)}
            </div>
            {selectedOrder && <div className="rounded-xl border border-[#748e40]/20 bg-[#eef3e8] p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5f654f]">Order linked automatically</p>
              <div className="mt-2 grid sm:grid-cols-3 gap-3 text-sm">
                <div><p className="text-xs text-[#5f654f]">Order number</p><p className="font-semibold text-[#182308]">{selectedOrder.orderNumber}</p></div>
                <div><p className="text-xs text-[#5f654f]">Customer</p><p className="font-semibold text-[#182308]">{selectedOrder.customer?.name || '—'}</p></div>
                <div><p className="text-xs text-[#5f654f]">City / order status</p><p className="font-semibold text-[#182308]">{selectedOrder.shippingAddress?.city || '—'} · {selectedOrder.status}</p></div>
              </div>
            </div>}
            {field('Customer-facing tracking update (optional)', <Input value={shipment.note} onChange={(event) => setShipment({ ...shipment, note: event.target.value })} placeholder="e.g. Parcel handed to TCS" />)}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-[#8a6a2f] max-w-2xl">Courier booking is not connected to a live TCS API yet. Add the AWB supplied by TCS; AFSANA will keep it linked to this order and use the saved tracking link.</p>
              <Button disabled={busy === 'create-shipment' || !shipment.orderId}>{busy === 'create-shipment' ? 'Creating…' : 'Create shipment'}</Button>
            </div>
          </form>
        )}
      </section>}

      <section className={panel}>
        <div className="flex items-center justify-between gap-2"><h2 className="font-display text-xl text-[#182308]">Recent shipments</h2><span className="text-xs text-[#5f654f]">{(data?.shipments || []).length} records</span></div>
        {loading ? <p className="text-sm text-[#5f654f]">Loading shipments…</p> : !(data?.shipments || []).length ? <p className="text-sm text-[#5f654f]">No shipments yet. Create one from a confirmed or packed order.</p> : (
          <div className="space-y-3">
            {data.shipments.map((item) => {
              const draft = drafts[item._id] || { courierId: item.courierId?._id || '', trackingNumber: item.trackingNumber || '', status: item.status, note: '' };
              const patch = (value) => setDrafts((current) => ({ ...current, [item._id]: { ...draft, ...value } }));
              return <div key={item._id} className="rounded-xl border border-[#263e0e]/10 bg-[#faf8f4] p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div><p className="text-sm font-semibold text-[#182308]">{item.order?.orderNumber || 'Order'} · {item.order?.customer?.name || 'Customer'}</p>
                    <p className="text-xs text-[#5f654f] mt-1">{item.order?.shippingAddress?.city || 'City unavailable'} · {item.createdAt ? new Date(item.createdAt).toLocaleDateString('en-PK') : ''}</p>
                    <p className="text-xs text-[#5f654f] mt-1">Courier: {item.courierId?.name || 'Not selected'} · Tracking: {item.trackingNumber || 'Not added yet'}</p>
                  </div>
                  <StatusPill status={item.status} />
                </div>
                <div className="grid sm:grid-cols-3 gap-3">
                  {field('Courier', <Select value={draft.courierId} onChange={(event) => patch({ courierId: event.target.value })}><option value="">No courier selected</option>{activeCouriers.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</Select>)}
                  {field(/tcs/i.test(item.courierId?.name || '') ? 'TCS consignment / tracking number' : 'Tracking number', <Input value={draft.trackingNumber} onChange={(event) => patch({ trackingNumber: event.target.value })} placeholder="Courier AWB / tracking number" />)}
                  {field('Shipment status', <Select value={draft.status} onChange={(event) => patch({ status: event.target.value })}>{STATUSES.map((status) => <option key={status}>{status}</option>)}</Select>)}
                </div>
                {field('Customer-facing update (optional)', <Input value={draft.note} onChange={(event) => patch({ note: event.target.value })} placeholder="Add a delivery update" />)}
                <div className="flex justify-end"><Button size="sm" disabled={!can('shipping.edit') || busy === item._id} onClick={() => act(item._id, () => shippingApi.updateShipment(item._id, draft))}>{busy === item._id ? 'Saving…' : 'Save shipment'}</Button></div>
                {(item.events || []).length > 0 && <p className="text-xs text-[#5f654f] border-t border-[#263e0e]/10 pt-2 break-words">{item.events.slice(-3).reverse().map((event) => `${event.status}${event.note ? ` — ${event.note}` : ''} · ${new Date(event.at).toLocaleString('en-PK')}`).join('  |  ')}</p>}
              </div>;
            })}
          </div>
        )}
      </section>
    </div>
  );
}
