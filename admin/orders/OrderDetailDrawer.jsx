import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Button from "../components/Button";
import Drawer from "../components/Drawer";
import StatusPill from "../components/StatusPill";
import ConfirmDialog from "../components/ConfirmDialog";
import { Field, Input, Select, Textarea } from "../components/FormFields";
import OrderTimeline from "./OrderTimeline";
import useApi from "../../src/hooks/useApi";
import { useAuth } from "../../src/auth/AuthContext";
import { ordersApi } from "../../src/services";
import {
  EDITABLE_PAYMENT_STATUSES, PAYMENT_TONE, canEditPayment, isReturnsFlow, money, nextStatuses, toDetail,
} from "../../src/services/mappers/orders";

/**
 * Order detail. Loads GET /orders/admin/:id itself.
 * Status: only the moves the server allows (mapper copy of TRANSITIONS). After Delivered there are no buttons - only a Returns link.
 * Fields the role may not see (phone / address / notes / payments / cost) arrive missing and are shown as hidden.
 * @param {string|null} orderId  open when set
 * @param {() => void} onClose
 * @param {() => void} [onChanged]  called after any successful write so the list can refresh
 */
export default function OrderDetailDrawer({ orderId, onClose, onChanged }) {
  const { can } = useAuth();
  const { data, loading, error, reload } = useApi(() => (orderId ? ordersApi.adminGet(orderId) : Promise.resolve(null)), [orderId]);
  const o = data?.order && data.order._id === orderId ? toDetail(data.order) : null;

  const [statusNote, setStatusNote] = useState("");
  const [confirm, setConfirm] = useState(null); // status the person is about to move to
  const [payStatus, setPayStatus] = useState("Pending");
  const [payRef, setPayRef] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");
  const [noteText, setNoteText] = useState("");
  const [noteBusy, setNoteBusy] = useState(false);
  const [noteError, setNoteError] = useState("");

  useEffect(() => { setStatusNote(""); setConfirm(null); setNoteText(""); setNoteError(""); setPayError(""); }, [orderId]);
  useEffect(() => { if (o) { setPayStatus(o.paymentStatus); setPayRef(o.paymentReference); } }, [o?.id, o?.paymentStatus, o?.paymentReference]); // eslint-disable-line react-hooks/exhaustive-deps

  const after = async () => { await reload(); onChanged?.(); };

  const changeStatus = async () => {
    try {
      await ordersApi.setStatus(o.id, confirm, statusNote.trim() || undefined);
      setStatusNote("");
      await after();
    } catch (e) {
      reload(); // e.g. "just updated by someone else" -> show the fresh state behind the dialog
      throw e;
    }
  };

  const savePayment = async () => {
    setPayBusy(true); setPayError("");
    try { await ordersApi.setPayment(o.id, payStatus, payRef.trim() || undefined); await after(); }
    catch (e) { setPayError(e.message); }
    finally { setPayBusy(false); }
  };

  const addNote = async () => {
    setNoteBusy(true); setNoteError("");
    try { await ordersApi.addNote(o.id, noteText.trim()); setNoteText(""); await after(); }
    catch (e) { setNoteError(e.details?.[0]?.message || e.message); }
    finally { setNoteBusy(false); }
  };

  const next = o ? nextStatuses(o.status) : [];
  const paymentChanged = o && (payStatus !== o.paymentStatus || payRef.trim() !== o.paymentReference);

  return (
    <>
      <Drawer open={Boolean(orderId)} onClose={onClose} size="lg" title={o ? o.orderNumber : "Order"}
        footer={<Button variant="secondary" onClick={onClose}>Close</Button>}>
        {!o && loading && <p className="text-sm text-[#182308]-muted">Loading…</p>}
        {error && <div className="space-y-3"><p className="text-sm text-[#9b3f3f]">{error.message}</p><Button variant="secondary" size="sm" onClick={reload}>Try again</Button></div>}

        {o && (
          <div className="space-y-6">
            <section className="rounded-2xl border border-[#263e0e]/10 bg-[#f3f1e9] p-4 sm:p-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div><p className="text-xs font-semibold uppercase tracking-wider text-[#5f654f]">Order total</p>
                  <p className="font-display text-2xl sm:text-3xl text-[#182308] mt-1">{money(o.total)}</p>
                  <p className="text-xs text-[#5f654f] mt-1">{o.orderNumber} · {o.createdAt ? new Date(o.createdAt).toLocaleString("en-PK", { dateStyle: "medium", timeStyle: "short" }) : "Date unavailable"}</p>
                </div>
                <div className="flex flex-wrap gap-2"><StatusPill status={o.status} /><StatusPill status={o.paymentStatus} tone={PAYMENT_TONE[o.paymentStatus]} /></div>
              </div>
            </section>

            <section className="rounded-2xl border border-[#263e0e]/10 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-[#182308]">Order details</h3><span className="text-[11px] text-[#5f654f]">Reference & customer information</span></div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div><p className="text-xs text-[#5f654f]">Order ID</p><p className="font-medium text-[#182308] break-all">{o.orderNumber}</p></div>
                <div><p className="text-xs text-[#5f654f]">Payment method</p><p className="font-medium text-[#182308]">{o.methodLabel}</p></div>
                <div><p className="text-xs text-[#5f654f]">Customer</p><p className="font-medium text-[#182308]">{o.customer.name}</p></div>
                <div><p className="text-xs text-[#5f654f]">Phone / Email</p><p className="font-medium text-[#182308] break-words">{o.customer.phone || "Phone hidden"}{o.customer.email ? ` · ${o.customer.email}` : ""}</p></div>
                <div className="sm:col-span-2"><p className="text-xs text-[#5f654f]">Delivery address</p>
                  {o.address ? <div className="font-medium text-[#182308]">{o.address.fullName && <p>{o.address.fullName}</p>}{o.address.lines.map((line, index) => <p key={index}>{line}</p>)}{o.address.cityLine && <p>{o.address.cityLine}</p>}</div> : <p className="text-[#5f654f]">Address hidden</p>}
                </div>
              </div>
            </section>
            {o.status === "Cancelled" && o.cancelledReason && <p className="rounded-xl bg-[#f7e7e5] px-4 py-3 text-sm text-[#9b3f3f]">Cancelled: “{o.cancelledReason}”</p>}

            <section className="rounded-2xl border border-[#263e0e]/10 bg-white p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-2"><h3 className="text-sm font-semibold text-[#182308]">Products in this order</h3><span className="rounded-full bg-[#f3f1e9] px-2.5 py-1 text-xs text-[#5f654f]">{o.items.length} {o.items.length === 1 ? "item" : "items"}</span></div>
              {o.items.length === 0 ? <p className="text-sm text-[#5f654f] py-2">No items found.</p> : (
                <div className="space-y-2">
                  {o.items.map((i, index) => (
                    <div key={i.key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#263e0e]/10 bg-[#faf8f4] p-3">
                      <div className="min-w-0"><p className="text-sm font-semibold text-[#182308] break-words">{index + 1}. {i.name}</p>
                        <p className="text-xs text-[#5f654f] mt-1">{[i.sku, i.sizeMl ? `${i.sizeMl} ml` : ""].filter(Boolean).join(" · ")}</p>
                        <p className="text-xs text-[#5f654f] mt-1">Qty {i.quantity} × {money(i.unitPrice)}{i.costPrice !== null ? ` · Cost ${money(i.costPrice)}` : ""}</p>
                      </div>
                      <p className="font-semibold text-[#182308] tabular-nums">{money(i.lineTotal)}</p>
                    </div>
                  ))}
                </div>
              )}
              <div className="rounded-xl bg-[#f3f1e9] p-4 space-y-2 text-sm">
                <div className="flex justify-between gap-4 text-[#5f654f]"><span>Items subtotal</span><span className="tabular-nums">{money(o.subtotal)}</span></div>
                <div className="flex justify-between gap-4 text-[#5f654f]"><span>Delivery / shipping</span><span className="tabular-nums">{money(o.shipping)}</span></div>
                {o.discount > 0 && <div className="flex justify-between gap-4 text-[#3d6b3d]"><span>Discount{o.couponCode ? ` · ${o.couponCode}` : ""}</span><span className="tabular-nums">−{money(o.discount)}</span></div>}
                <div className="flex justify-between gap-4 border-t border-[#263e0e]/15 pt-3 text-base font-bold text-[#182308]"><span>Final total</span><span className="tabular-nums">{money(o.total)}</span></div>
              </div>
            </section>
            {o.referral && (
              <section className="rounded-2xl border border-[#b99552]/40 bg-[#fbf4e5] p-4 space-y-2">
                <h3 className="text-sm font-semibold text-[#6f5425]">Referral applied</h3>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  {o.referral.partnerName && <div><p className="text-xs text-[#8a7042]">Partner</p><p className="font-medium text-[#5d4724]">{o.referral.partnerName}</p></div>}
                  {o.referral.code && <div><p className="text-xs text-[#8a7042]">Referral code</p><p className="font-medium text-[#5d4724]">{o.referral.code}</p></div>}
                  {o.referral.source && <div><p className="text-xs text-[#8a7042]">Source</p><p className="font-medium text-[#5d4724]">{o.referral.source === "referral_link" ? "Referral link" : "Promo code"}</p></div>}
                  {o.referral.discountAmount > 0 && <div><p className="text-xs text-[#8a7042]">Referral benefit</p><p className="font-medium text-[#5d4724]">{money(o.referral.discountAmount)}</p></div>}
                </div>
              </section>
            )}

            {/* status */}
            <div className="space-y-3">
              <p className="text-sm text-[#182308]">Order status</p>
              {isReturnsFlow(o.status) ? (
                <div className="text-sm text-[#182308]-muted space-y-2">
                  <p>After delivery, the status changes only through Returns.</p>
                  {can("returns.view") && <Link to={`/admin/returns?q=${encodeURIComponent(o.orderNumber)}`} className="inline-block text-[#748e40] hover:underline">View returns →</Link>}
                </div>
              ) : next.length === 0 ? (
                <p className="text-sm text-[#182308]-muted">No further status changes are possible.</p>
              ) : can("orders.changeStatus") ? (
                <>
                  <Field label="Note (optional)" hint="Saved on the timeline; for a cancellation it is kept as the reason.">
                    <Input value={statusNote} maxLength={300} onChange={(e) => setStatusNote(e.target.value)} placeholder="e.g. Customer asked to cancel" />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    {next.map((s) => <Button key={s} size="sm" variant={s === "Cancelled" ? "danger" : "primary"} onClick={() => setConfirm(s)}>Mark {s}</Button>)}
                  </div>
                </>
              ) : <p className="text-sm text-[#182308]-muted">You do not have permission to change the status.</p>}
            </div>

            {/* payment */}
            <div className="space-y-3">
              <p className="text-sm text-[#182308]">Payment</p>
              {!canEditPayment(o.paymentStatus) ? (
                <p className="text-sm text-[#182308]-muted">Refunds are recorded from the Returns screen, so this cannot be edited here.</p>
              ) : can("payments.changeStatus") ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Payment status">
                      <Select value={payStatus} onChange={(e) => setPayStatus(e.target.value)}>
                        {EDITABLE_PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                      </Select>
                    </Field>
                    <Field label="Reference (optional)" hint={o.payments === null ? "Payment details are hidden for your role." : "e.g. bank transaction ID"}>
                      <Input value={payRef} maxLength={100} onChange={(e) => setPayRef(e.target.value)} />
                    </Field>
                  </div>
                  {payError && <p role="alert" className="text-sm text-[#9b3f3f]">{payError}</p>}
                  <Button size="sm" onClick={savePayment} disabled={payBusy || !paymentChanged}>{payBusy ? "Saving…" : "Update payment"}</Button>
                </>
              ) : <p className="text-sm text-[#182308]-muted">You do not have permission to change the payment status.</p>}
            </div>

            {/* shipment (created / updated on the Shipping screen) */}
            <div className="space-y-1">
              <p className="text-sm text-[#182308]">Shipment</p>
              {o.shipment ? (
                <div className="text-sm text-[#182308]-muted space-y-0.5">
                  <p>Status: <span className="text-[#182308]">{o.shipment.status}</span></p>
                  <p>Courier: {o.shipment.courier || "—"}</p>
                  <p>Tracking number: {o.shipment.trackingNumber ? (/^https:\/\//i.test(o.shipment.trackingUrl || "") ? <a href={o.shipment.trackingUrl} target="_blank" rel="noopener noreferrer" className="text-[#748e40] hover:underline">{o.shipment.trackingNumber}</a> : <span className="text-[#182308]">{o.shipment.trackingNumber}</span>) : "—"}</p>
                  {can("shipping.view") && <Link to={`/admin/shipping?orderId=${encodeURIComponent(o.id)}`} className="inline-block text-[#748e40] hover:underline">Manage shipment for this order</Link>}
                </div>
              ) : (
                <p className="text-sm text-[#182308]-muted">
                  No shipment yet.{" "}
                  {["Confirmed", "Processing", "Packed"].includes(o.status) && can("shipping.view") && <Link to={`/admin/shipping?orderId=${encodeURIComponent(o.id)}`} className="text-[#748e40] hover:underline">Create shipment for this order</Link>}
                </p>
              )}
            </div>

            {/* timeline */}
            <div>
              <p className="text-sm text-[#182308] mb-3">Timeline</p>
              <OrderTimeline steps={o.timeline} />
            </div>

            {/* notes */}
            <div className="space-y-3">
              <p className="text-sm text-[#182308]">Internal notes <span className="text-xs text-[#182308]-muted">(staff only, never shown to the customer)</span></p>
              {o.notes === null ? (
                <p className="text-sm text-[#182308]-muted">Notes are hidden for your role.</p>
              ) : (
                <>
                  {o.notes.length === 0 && <p className="text-sm text-[#182308]-muted">No notes yet.</p>}
                  <ul className="space-y-2">
                    {o.notes.map((n) => (
                      <li key={n.key} className="border border-[#263e0e]/10 rounded-sm px-3 py-2 text-sm">
                        <p className="text-[#182308] whitespace-pre-wrap">{n.text}</p>
                        <p className="text-xs text-[#182308]-muted mt-1">{n.at}</p>
                      </li>
                    ))}
                  </ul>
                  {can("orders.edit") && (
                    <div className="space-y-2">
                      <Textarea rows={3} maxLength={500} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder="Add a note…" error={Boolean(noteError)} />
                      {noteError && <p role="alert" className="text-sm text-[#9b3f3f]">{noteError}</p>}
                      <Button size="sm" variant="secondary" onClick={addNote} disabled={noteBusy || !noteText.trim()}>{noteBusy ? "Adding…" : "Add note"}</Button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </Drawer>

      <ConfirmDialog
        open={Boolean(confirm)}
        danger={confirm === "Cancelled"}
        title={confirm ? `Mark order as ${confirm}?` : ""}
        message={confirm === "Cancelled" ? "Stock for this order goes back on the shelf. This cannot be undone." : confirm === "Shipped" ? "Reserved stock is taken off the shelf when an order is shipped." : confirm === "Delivered" ? "A Cash on Delivery order will be marked Paid. After this, only Returns can change the status." : "The customer's tracking page will show this update."}
        confirmLabel={confirm ? `Mark ${confirm}` : "Confirm"}
        onConfirm={changeStatus}
        onClose={() => setConfirm(null)}
      />
    </>
  );
}
