'use client';

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR, formatDate } from '@/lib/api';
import { Plus, Search, X, CheckCircle2, AlertCircle, IndianRupee, Ban } from 'lucide-react';

export default function ReservationsPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [payModal, setPayModal] = useState<any>(null);
  const [payAmount, setPayAmount] = useState(2000);
  const [payMethod, setPayMethod] = useState('upi');
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // F5: Auto-open New Reservation modal when navigated via Header "+ Create" (?new=1)
  useEffect(() => {
    if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('new') === '1') {
      setModalOpen(true);
    }
  }, []);

  const defaultPropId =
    selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const [form, setForm] = useState({
    propertyId: defaultPropId,
    roomId: '',
    guestName: '',
    guestMobile: '',
    guestEmail: '',
    checkInDate: new Date().toISOString().slice(0, 10),
    checkOutDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
    adults: 2,
    children: 0,
    source: 'direct',
    advancePaid: 0,
    paymentMethod: 'upi',
    b2bAllotmentId: '',
    specialRequests: '',
  });

  const { data, isLoading } = useQuery({
    queryKey: ['reservations', selectedPropertyId, status, search],
    queryFn: () =>
      apiFetch(
        `/pms/reservations?propertyId=${selectedPropertyId}&status=${status}&search=${encodeURIComponent(search)}`,
      ),
  });

  const { data: roomsData } = useQuery({
    queryKey: ['pms-rooms', form.propertyId || selectedPropertyId],
    queryFn: () => apiFetch(`/pms/rooms?propertyId=${form.propertyId || selectedPropertyId}`),
    enabled: Boolean(user),
  });

  const { data: glampingData } = useQuery({
    queryKey: ['pms-b2b-allotments', form.propertyId || selectedPropertyId],
    queryFn: () => apiFetch(`/pms/glamping/overview?propertyId=${form.propertyId || selectedPropertyId}`),
    enabled: Boolean(user) && modalOpen,
  });

  const statusMut = useMutation({
    mutationFn: ({ id, nextStatus, reason }: { id: string; nextStatus: string; reason?: string }) =>
      apiFetch(`/pms/reservations/${id}/status`, { method: 'PATCH', body: { status: nextStatus, reason } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reservations'] });
      qc.invalidateQueries({ queryKey: ['visual-board'] });
      setBanner('Reservation status updated.');
    },
  });

  const paymentMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pms/reservations/${payModal.id}/payments`, {
        method: 'POST',
        body: { amount: payAmount, paymentMethod: payMethod },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reservations'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setBanner(`Payment of ${formatINR(payAmount)} recorded for ${payModal.booking_reference}.`);
      setPayModal(null);
    },
  });

  const createMutation = useMutation({
    mutationFn: (payload: any) =>
      apiFetch('/pms/reservations', { method: 'POST', body: payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['reservations'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setModalOpen(false);
      setErrorMsg('');
    },
    onError: (err: any) => setErrorMsg(err.message || 'Failed to create reservation'),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    createMutation.mutate({
      ...form,
      propertyId: form.propertyId || defaultPropId,
      adults: Number(form.adults),
      children: Number(form.children),
      advancePaid: Number(form.advancePaid || 0),
      b2bAllotmentId: form.b2bAllotmentId || undefined,
      isB2bBooking: Boolean(form.b2bAllotmentId),
    });
  };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Reservations &amp; Walk-in Bookings</h1>
            <p className="text-sm text-slate-500">
              Conflict-protected bookings with automatic rate calculation and advance payment tracking.
            </p>
          </div>
          <button
            onClick={() => {
              setForm((f) => ({ ...f, propertyId: defaultPropId }));
              setModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-sm font-semibold shadow-xs"
          >
            <Plus className="w-4 h-4" /> New Reservation / Walk-in
          </button>
        </div>

        {banner && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}

        {/* Filters */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3 items-center justify-between">
          <div className="relative w-full sm:w-80">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search booking ref, guest name, mobile..."
              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-[#050A32]"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['all', 'confirmed', 'checked_in', 'checked_out', 'tentative', 'cancelled'].map((s) => (
              <button
                key={s}
                onClick={() => setStatus(s)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                  status === s ? 'bg-[#050A32] text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {s.replace('_', ' ')}
              </button>
            ))}
          </div>
        </div>

        {/* Mobile Stacked Card View (G6 — Zero Horizontal Scroll on Phones) */}
        <div className="md:hidden space-y-3">
          {(data?.reservations || []).map((r: any) => (
            <div key={r.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 shadow-2xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono font-bold text-xs text-[#050A32]">{r.booking_reference}</div>
                  <div className="font-bold text-sm text-slate-900">{r.guest_name}</div>
                  <div className="text-xs text-slate-500">{r.guest_mobile}</div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold capitalize bg-blue-50 text-blue-700">
                  {r.status.replace('_', ' ')}
                </span>
              </div>
              <div className="text-xs text-slate-600 flex items-center justify-between pt-2 border-t border-slate-100">
                <span>{r.rooms?.[0]?.roomNumber || 'Unassigned'} · {formatDate(r.check_in_date)} → {formatDate(r.check_out_date)}</span>
              </div>
              <div className="flex items-center justify-between text-xs font-mono pt-1">
                <span className="text-slate-600">Total: <strong>{formatINR(r.total_amount)}</strong></span>
                <span className="text-[#F00018] font-bold">Due: {formatINR(r.balance_due)}</span>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                {Number(r.balance_due) > 0 && !['cancelled', 'no_show'].includes(r.status) && (
                  <button
                    onClick={() => {
                      setPayModal(r);
                      setPayAmount(Number(r.balance_due));
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold"
                  >
                    <IndianRupee className="w-3 h-3" /> Pay
                  </button>
                )}
                {['tentative', 'confirmed'].includes(r.status) && (
                  <button
                    onClick={() =>
                      statusMut.mutate({ id: r.id, nextStatus: 'cancelled', reason: 'Cancelled by staff' })
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold"
                  >
                    <Ban className="w-3 h-3" /> Cancel
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Reservations Table */}
        <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Booking Ref</th>
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Property &amp; Room</th>
                  <th className="px-4 py-3">Stay Dates</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Advance</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {isLoading ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      Loading reservations...
                    </td>
                  </tr>
                ) : (data?.reservations || []).length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                      No reservations found for this filter.
                    </td>
                  </tr>
                ) : (
                  (data?.reservations || []).map((r: any) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3 font-mono font-semibold text-[#050A32]">
                        {r.booking_reference}
                        <div className="text-[11px] font-sans font-normal text-slate-400 uppercase">
                          {r.source?.replace(/_/g, ' ')}
                        </div>
                        {r.b2b_partner_name && (
                          <div className="text-[10px] font-sans font-semibold text-indigo-700">
                            B2B: {r.b2b_partner_name}
                          </div>
                        )}
                        {r.ota_channel_name && (
                          <div className="text-[10px] font-sans font-semibold text-amber-700">
                            OTA: {r.ota_channel_name}{r.external_booking_id ? ` (${r.external_booking_id})` : ''}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{r.guest_name}</div>
                        <div className="text-xs text-slate-500">{r.guest_mobile}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-semibold text-slate-700">{r.property_name}</div>
                        <div className="text-xs text-slate-500">
                          {r.rooms?.[0] ? `${r.rooms[0].roomNumber} · ${r.rooms[0].categoryName}` : 'Unassigned'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700">
                        {formatDate(r.check_in_date)} → {formatDate(r.check_out_date)}
                        <div className="text-[11px] text-slate-400">
                          {r.adults}A / {r.children}C
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-semibold capitalize ${
                            r.status === 'checked_in'
                              ? 'bg-emerald-50 text-emerald-700'
                              : r.status === 'confirmed'
                              ? 'bg-blue-50 text-blue-700'
                              : r.status === 'checked_out'
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {r.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatINR(r.total_amount)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-700">
                        {formatINR(r.advance_paid)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-[#F00018]">
                        {formatINR(r.balance_due)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                        {Number(r.balance_due) > 0 && !['cancelled', 'no_show'].includes(r.status) && (
                          <button
                            onClick={() => {
                              setPayModal(r);
                              setPayAmount(Number(r.balance_due));
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold"
                          >
                            <IndianRupee className="w-3 h-3" /> Pay
                          </button>
                        )}
                        {['tentative', 'confirmed'].includes(r.status) && (
                          <button
                            onClick={() =>
                              statusMut.mutate({ id: r.id, nextStatus: 'cancelled', reason: 'Cancelled by staff' })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold"
                          >
                            <Ban className="w-3 h-3" /> Cancel
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* New Reservation Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="text-lg font-bold text-slate-900">Create Reservation / Walk-in</h2>
              <button onClick={() => setModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                {errorMsg}
              </div>
            )}

            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Property</label>
                  <select
                    value={form.propertyId}
                    onChange={(e) => setForm({ ...form, propertyId: e.target.value, roomId: '' })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    {user?.properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Accommodation Unit</label>
                  <select
                    required
                    value={form.roomId}
                    onChange={(e) => setForm({ ...form, roomId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="">Select Room / Cottage / Villa...</option>
                    {(roomsData?.rooms || []).map((rm: any) => (
                      <option key={rm.id} value={rm.id}>
                        {rm.room_number} — {rm.category_name} ({formatINR(rm.base_price)}/night)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Check-in Date</label>
                  <input
                    type="date"
                    required
                    value={form.checkInDate}
                    onChange={(e) => setForm({ ...form, checkInDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Check-out Date</label>
                  <input
                    type="date"
                    required
                    value={form.checkOutDate}
                    onChange={(e) => setForm({ ...form, checkOutDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Guest Full Name</label>
                  <input
                    required
                    value={form.guestName}
                    onChange={(e) => setForm({ ...form, guestName: e.target.value })}
                    placeholder="e.g. Vikramaditya Rao"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Mobile Number</label>
                  <input
                    required
                    value={form.guestMobile}
                    onChange={(e) => setForm({ ...form, guestMobile: e.target.value })}
                    placeholder="+91 98765 00000"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Source</label>
                  <select
                    value={form.source}
                    onChange={(e) => setForm({ ...form, source: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="direct">Direct</option>
                    <option value="walk_in">Walk-in</option>
                    <option value="phone">Phone</option>
                    <option value="whatsapp">WhatsApp</option>
                    <option value="b2b_partner">B2B Channel Partner</option>
                    <option value="ota_makemytrip">OTA — MakeMyTrip / Goibibo</option>
                    <option value="ota_booking_com">OTA — Booking.com</option>
                    <option value="ota_agoda">OTA — Agoda</option>
                    <option value="ota_airbnb">OTA — Airbnb</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Advance Paid (INR)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.advancePaid}
                    onChange={(e) => setForm({ ...form, advancePaid: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="cash">Cash</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                </div>
              </div>

              {/* Optional B2B Partner Allotment Link */}
              {(glampingData?.allotments || []).filter((a: any) => a.status === 'active').length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    B2B Partner Allotment (Optional — auto-tracks Partner Sold Count)
                  </label>
                  <select
                    value={form.b2bAllotmentId}
                    onChange={(e) => setForm({ ...form, b2bAllotmentId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-indigo-200 bg-indigo-50/40 text-sm"
                  >
                    <option value="">Direct / Non-B2B Booking</option>
                    {(glampingData?.allotments || [])
                      .filter((a: any) => a.status === 'active')
                      .map((al: any) => (
                        <option key={al.id} value={al.id}>
                          {al.partner_name} — {al.category_name} ({al.allotted_count - al.sold_count} left)
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-[#F00018] hover:bg-[#d10015] text-white text-sm font-semibold"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {createMutation.isPending ? 'Saving...' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Modal (F3) */}
      {payModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-2">
              <h3 className="font-bold text-slate-900 text-sm">Record Payment — {payModal.booking_reference}</h3>
              <button onClick={() => setPayModal(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-semibold text-slate-600">Amount (INR)</label>
                <input
                  type="number"
                  min="1"
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="upi">UPI</option>
                  <option value="card">Card</option>
                  <option value="cash">Cash</option>
                  <option value="bank_transfer">Bank Transfer</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setPayModal(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
              <button
                onClick={() => paymentMut.mutate()}
                disabled={paymentMut.isPending}
                className="px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-bold"
              >
                Save Payment
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
