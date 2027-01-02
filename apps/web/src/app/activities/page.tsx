'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import { Compass, Clock, Users, CheckCircle2, AlertCircle, X } from 'lucide-react';

export default function ActivitiesPage() {
  const { selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [bookSlot, setBookSlot] = useState<any>(null);
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [quantity, setQuantity] = useState(2);
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [reservationId, setReservationId] = useState('');
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const { data } = useQuery({
    queryKey: ['activity-slots', selectedPropertyId, date],
    queryFn: () => apiFetch(`/pms/activities/slots?propertyId=${selectedPropertyId}&date=${date}`),
  });

  const { data: inHouseData } = useQuery({
    queryKey: ['activities-inhouse', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/reservations?propertyId=${selectedPropertyId}&status=checked_in`),
  });

  const inHouseStays = inHouseData?.reservations || [];

  const bookMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/activities/bookings', {
        method: 'POST',
        body: {
          slotId: bookSlot.id,
          bookingDate: date,
          guestName,
          guestMobile,
          quantity,
          paymentMethod,
          reservationId: reservationId || undefined,
          postToRoomFolio: paymentMethod === 'room_charge',
        },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['activity-slots'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      qc.invalidateQueries({ queryKey: ['front-desk-res'] });
      qc.invalidateQueries({ queryKey: ['guest-folio'] });
      setBanner(
        `Booked ${res.booking.booking_reference} (${res.booking.quantity} spot(s)) — ${formatINR(res.booking.total_amount)}${
          res.folioPosted ? ' · Posted to Guest PMS Folio (Activities Bucket)' : ''
        }`,
      );
      setBookSlot(null);
      setGuestName('');
      setGuestMobile('');
      setReservationId('');
      setPaymentMethod('upi');
      setErrorMsg('');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Booking failed'),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Compass className="w-6 h-6 text-[#F00018]" /> Day-Use, Hourly &amp; Activity Slots
            </h1>
            <p className="text-sm text-slate-500">
              Time-slotted Red Rush Adventure Park passes (Zipline, ATV, Kayaking) and hourly Day Cabanas with live capacity control.
            </p>
          </div>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono font-semibold"
          />
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}

        {/* Slot Cards */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(data?.slots || []).map((s: any) => {
            const pct = Math.min(100, Math.round((Number(s.booked_count) / Math.max(1, Number(s.max_capacity))) * 100));
            return (
              <div key={s.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 font-semibold uppercase text-[#050A32]">
                      {s.slot_type.replace(/_/g, ' ')}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-slate-500">
                      <Clock className="w-3.5 h-3.5" /> {s.start_time} – {s.end_time}
                    </span>
                  </div>
                  <h3 className="font-bold text-slate-900">{s.name}</h3>
                  <p className="text-xs text-slate-500">
                    {s.property_name} · Lead: {s.instructor_name || 'Staff'}
                  </p>
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-xs">
                      <span className="inline-flex items-center gap-1 text-slate-600">
                        <Users className="w-3.5 h-3.5" /> {s.booked_count} / {s.max_capacity} booked
                      </span>
                      <span className="font-semibold text-emerald-700">{s.remaining_capacity} left</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                      <div className="h-full bg-[#F00018] rounded-full transition-all" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="font-mono font-bold text-base text-[#050A32]">{formatINR(s.price)}</span>
                  <button
                    onClick={() => {
                      setBookSlot(s);
                      setErrorMsg('');
                    }}
                    disabled={s.remaining_capacity <= 0}
                    className="px-4 py-2 rounded-xl bg-[#050A32] hover:bg-[#0d1552] text-white text-xs font-bold disabled:opacity-40"
                  >
                    {s.remaining_capacity > 0 ? 'Book Slot' : 'Sold Out'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Today's Slot Bookings Table */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h2 className="font-bold text-slate-900 mb-3">Slot Bookings for {date}</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500 border-b">
                <tr>
                  <th className="py-2">Ref</th>
                  <th className="py-2">Activity / Cabana Slot</th>
                  <th className="py-2">Guest</th>
                  <th className="py-2 text-right">Spots</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(data?.bookings || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-xs text-slate-400">No activity slots booked for {date}.</td>
                  </tr>
                ) : (
                  data.bookings.map((b: any) => (
                    <tr key={b.id}>
                      <td className="py-2.5 font-mono font-semibold text-xs text-[#050A32]">{b.booking_reference}</td>
                      <td className="py-2.5 text-xs font-medium">{b.slot_name} ({b.start_time})</td>
                      <td className="py-2.5 text-xs">{b.guest_name} {b.guest_mobile ? `· ${b.guest_mobile}` : ''}</td>
                      <td className="py-2.5 text-right font-mono text-xs">{b.quantity}</td>
                      <td className="py-2.5 text-right font-mono font-semibold text-xs">{formatINR(b.total_amount)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {bookSlot && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="font-bold text-slate-900">{bookSlot.name}</h3>
                <p className="text-xs text-slate-500">{date} · {bookSlot.start_time}–{bookSlot.end_time} · {bookSlot.remaining_capacity} left</p>
              </div>
              <button onClick={() => setBookSlot(null)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            {errorMsg && (
              <div className="p-2.5 rounded-lg bg-red-50 text-xs text-red-700 flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                bookMut.mutate();
              }}
              className="space-y-3"
            >
              <input required placeholder="Guest Name *" value={guestName} onChange={(e) => setGuestName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input placeholder="Mobile Number" value={guestMobile} onChange={(e) => setGuestMobile(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate-500">Participants / Spots</label>
                  <input type="number" min="1" max={bookSlot.remaining_capacity} value={quantity} onChange={(e) => setQuantity(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate-500">Payment</label>
                  <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="cash">Cash</option>
                    <option value="room_charge">Room Charge (PMS Folio)</option>
                  </select>
                </div>
              </div>
              {paymentMethod === 'room_charge' && (
                <div>
                  <label className="text-xs font-semibold text-amber-700">Select In-House Guest Stay *</label>
                  <select
                    required
                    value={reservationId}
                    onChange={(e) => {
                      const rid = e.target.value;
                      setReservationId(rid);
                      const stay = inHouseStays.find((s: any) => s.id === rid);
                      if (stay) {
                        setGuestName(stay.guest_name || '');
                        setGuestMobile(stay.guest_mobile || '');
                      }
                    }}
                    className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold"
                  >
                    <option value="">Choose checked-in room / guest...</option>
                    {inHouseStays.map((r: any) => (
                      <option key={r.id} value={r.id}>
                        Room {r.rooms?.[0]?.roomNumber || '—'} · {r.guest_name} ({r.booking_reference})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setBookSlot(null)} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
                <button type="submit" disabled={bookMut.isPending} className="px-5 py-2 rounded-lg bg-[#F00018] text-white text-sm font-bold">
                  Confirm Slot Booking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
