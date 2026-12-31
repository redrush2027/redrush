'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { apiFetch, formatINR } from '@/lib/api';
import {
  MapPin,
  Phone,
  Mail,
  Calendar,
  Users,
  CheckCircle2,
  ShieldCheck,
  AlertCircle,
  Flame,
  CreditCard,
} from 'lucide-react';

declare global {
  interface Window {
    Razorpay?: any;
  }
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') return resolve(false);
    if (window.Razorpay) return resolve(true);
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

export default function PublicBookingEnginePage() {
  const [properties, setProperties] = useState<any[]>([]);
  const [gatewayInfo, setGatewayInfo] = useState<any>(null);
  const [selectedPropId, setSelectedPropId] = useState('');
  const [checkIn, setCheckIn] = useState(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [checkOut, setCheckOut] = useState(new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [availability, setAvailability] = useState<any[]>([]);
  const [addons, setAddons] = useState<any[]>([]);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);

  const [selectedCategory, setSelectedCategory] = useState<any>(null);
  const [guestName, setGuestName] = useState('');
  const [guestMobile, setGuestMobile] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [paymentOption, setPaymentOption] = useState<'advance' | 'full'>('full');
  const [policyAccepted, setPolicyAccepted] = useState(false);
  const [bookingResult, setBookingResult] = useState<any>(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    apiFetch('/public/booking/properties', { auth: false })
      .then((res) => {
        setProperties(res.properties || []);
        setGatewayInfo(res.paymentGateway || null);
        if (res.properties?.[0]) setSelectedPropId(res.properties[0].id);
      })
      .catch(() => {});
  }, []);

  const searchAvailability = async () => {
    if (!selectedPropId) return;
    setSearching(true);
    setErrorMsg('');
    setSelectedCategory(null);
    setBookingResult(null);
    try {
      const [res, addRes] = await Promise.all([
        apiFetch(
          `/public/booking/availability?propertyId=${selectedPropId}&checkIn=${checkIn}&checkOut=${checkOut}&adults=${adults}&children=${children}`,
          { auth: false },
        ),
        apiFetch(`/public/booking/addons?propertyId=${selectedPropId}`, { auth: false }),
      ]);
      setAvailability(res.availableCategories || []);
      setAddons(addRes.addons || []);
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not load availability');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    if (selectedPropId) searchAvailability();
  }, [selectedPropId]);

  const launchRazorpayModal = async (resPayload: any) => {
    const order = resPayload?.paymentOrder;
    const reservation = resPayload?.reservation;
    if (!order || order.status !== 'ready_for_checkout' || !order.orderId || !order.keyId) {
      return;
    }

    setPaying(true);
    setErrorMsg('');
    const loaded = await loadRazorpayCheckoutScript();
    if (!loaded || !window.Razorpay) {
      setPaying(false);
      setErrorMsg('Could not load Razorpay Checkout SDK. Your reservation is saved — click "Pay Online Now" to retry.');
      return;
    }

    const rzp = new window.Razorpay({
      key: order.keyId,
      amount: order.amountPaise,
      currency: order.currency || 'INR',
      name: 'Red Rush Adventure Resort',
      description: `Booking ${reservation.booking_reference}`,
      order_id: order.orderId,
      prefill: {
        name: guestName,
        email: guestEmail || undefined,
        contact: guestMobile,
      },
      theme: { color: '#F00018' },
      handler: async (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        try {
          const verified = await apiFetch('/public/booking/verify-payment', {
            method: 'POST',
            auth: false,
            body: {
              reservationId: reservation.id,
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature,
            },
          });
          setBookingResult((prev: any) => ({
            ...prev,
            reservation: verified.reservation || prev?.reservation,
            verifiedPayment: verified.payment,
            paymentOrder: {
              ...(prev?.paymentOrder || {}),
              status: 'paid',
              message: `Payment verified (${response.razorpay_payment_id}). Your reservation is Confirmed!`,
            },
          }));
        } catch (err: any) {
          setErrorMsg(err.message || 'Payment verification failed. Please contact front desk with your payment ID.');
        } finally {
          setPaying(false);
        }
      },
      modal: {
        ondismiss: () => {
          setPaying(false);
        },
      },
    });

    rzp.on('payment.failed', (resp: any) => {
      setPaying(false);
      setErrorMsg(resp?.error?.description || 'Payment failed. You can retry using the Pay Online Now button below.');
    });

    rzp.open();
  };

  const retryOnlinePayment = async () => {
    if (!bookingResult?.reservation?.id) return;
    setPaying(true);
    setErrorMsg('');
    try {
      const refreshed = await apiFetch(`/public/booking/recreate-order/${bookingResult.reservation.id}`, {
        method: 'POST',
        auth: false,
      });
      if (refreshed.alreadyPaid) {
        setBookingResult((prev: any) => ({ ...prev, reservation: refreshed.reservation }));
        setPaying(false);
        return;
      }
      const nextState = { ...bookingResult, ...refreshed };
      setBookingResult(nextState);
      await launchRazorpayModal(nextState);
    } catch (err: any) {
      setPaying(false);
      setErrorMsg(err.message || 'Could not initialize payment retry');
    }
  };

  const submitBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCategory) return;
    if (!policyAccepted) {
      setErrorMsg('Please accept the Terms & Conditions, Cancellation & Refund Policy, and Privacy Policy before confirming.');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await apiFetch('/public/booking/reserve', {
        method: 'POST',
        auth: false,
        body: {
          propertyId: selectedPropId,
          categoryId: selectedCategory.categoryId,
          checkInDate: checkIn,
          checkOutDate: checkOut,
          adults,
          children,
          guestName,
          guestMobile,
          guestEmail,
          specialRequests,
          addonIds: selectedAddonIds,
          paymentOption,
          policyAccepted,
          idempotencyKey: `web-${Date.now()}-${guestMobile}`,
        },
      });
      setBookingResult(res);
      setSelectedCategory(null);
      if (res?.paymentOrder?.status === 'ready_for_checkout') {
        await launchRazorpayModal(res);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Booking could not be completed');
    } finally {
      setSubmitting(false);
    }
  };

  const activeProp = properties.find((p) => p.id === selectedPropId);
  const gatewayConfigured = gatewayInfo?.status === 'configured';

  return (
    <div className="min-h-screen bg-[#F5F6FA] text-slate-900">
      <header className="bg-[#050A32] text-white">
        <div className="max-w-6xl mx-auto px-4 py-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <img
            src="/brands/red-rush/red-rush-original.png"
            alt="Red Rush Adventure Resort"
            className="h-14 object-contain"
          />
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-[#F00018]" /> +91 95584 87878
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#F00018]" /> Booking@redrushadventureresort.com
            </span>
          </div>
        </div>
      </header>

      <section className="bg-[#050A32] text-white pb-12 pt-4 px-4">
        <div className="max-w-5xl mx-auto space-y-6">
          <div className="text-center space-y-2">
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">
              Book Direct at Red Rush Vikarabad
            </h1>
            <p className="text-sm text-slate-300 flex items-center justify-center gap-1.5">
              <MapPin className="w-4 h-4 text-[#F00018]" />
              Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana – 501121
            </p>
          </div>

          <div className="bg-white text-slate-900 rounded-2xl p-4 shadow-xl grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Property</label>
              <select
                value={selectedPropId}
                onChange={(e) => setSelectedPropId(e.target.value)}
                disabled={properties.length === 0}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm font-semibold disabled:opacity-70"
              >
                {properties.length === 0 && <option value="">Loading properties...</option>}
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Check-in</label>
              <input
                type="date"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Check-out</label>
              <input
                type="date"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">Guests</label>
              <div className="flex gap-2">
                <input
                  type="number"
                  min="1"
                  max="10"
                  value={adults}
                  onChange={(e) => setAdults(Number(e.target.value))}
                  className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                  title="Adults"
                />
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={children}
                  onChange={(e) => setChildren(Number(e.target.value))}
                  className="w-full px-2.5 py-2.5 rounded-xl border border-slate-200 text-sm"
                  title="Children"
                />
              </div>
            </div>
            <button
              onClick={searchAvailability}
              disabled={searching}
              className="w-full py-2.5 px-4 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white font-bold text-sm transition"
            >
              {searching ? 'Checking...' : 'Check Availability'}
            </button>
          </div>
        </div>
      </section>

      <main className="max-w-5xl mx-auto px-4 py-10 space-y-8">
        {errorMsg && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" /> {errorMsg}
          </div>
        )}

        {bookingResult && (
          <div className="bg-white rounded-2xl border-2 border-emerald-500 p-6 space-y-3 shadow-sm">
            <div className="flex items-center gap-2 text-emerald-700 font-bold text-lg">
              <CheckCircle2 className="w-6 h-6" />{' '}
              {bookingResult.reservation.status === 'confirmed'
                ? `Booking Confirmed — Ref: ${bookingResult.reservation.booking_reference}`
                : `Reservation Held — Ref: ${bookingResult.reservation.booking_reference}`}
            </div>
            <p className="text-sm text-slate-600">
              Your stay at <strong>{activeProp?.name}</strong> (Unit <strong>{bookingResult.assignedRoom}</strong>) is{' '}
              <strong className="uppercase">{bookingResult.reservation.status}</strong>. Total:{' '}
              <strong>{formatINR(bookingResult.reservation.total_amount)}</strong> · Paid:{' '}
              <strong>{formatINR(bookingResult.reservation.advance_paid)}</strong> · Balance Due:{' '}
              <strong>{formatINR(bookingResult.reservation.balance_due)}</strong>.
            </p>
            <div
              className={`p-3 rounded-xl border text-xs ${
                bookingResult.reservation.status === 'confirmed'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
              }`}
            >
              <strong>Payment Gateway ({bookingResult.paymentOrder?.provider || 'razorpay'}):</strong>{' '}
              {bookingResult.paymentOrder?.message}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {bookingResult.reservation.status !== 'confirmed' &&
                (bookingResult.paymentOrder?.status === 'ready_for_checkout' || gatewayConfigured) && (
                  <button
                    type="button"
                    disabled={paying}
                    onClick={retryOnlinePayment}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-bold"
                  >
                    <CreditCard className="w-4 h-4" />
                    {paying
                      ? 'Opening Razorpay...'
                      : `Pay Online Now (${formatINR((bookingResult.paymentOrder?.amountPaise || 0) / 100)})`}
                  </button>
                )}
              <Link
                href={`/checkin/${bookingResult.reservation.booking_reference}`}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#050A32] hover:bg-[#0d1552] text-white text-xs font-bold"
              >
                <ShieldCheck className="w-4 h-4 text-cyan-300" /> Complete Express Pre-Check-in &amp; Sign Adventure Waiver →
              </Link>
            </div>
          </div>
        )}

        <div className="space-y-4">
          <h2 className="text-xl font-bold text-[#050A32]">
            Available Accommodations at {activeProp?.name || 'Red Rush'}
          </h2>
          {availability.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
              No accommodations available for the selected dates. Try adjusting your check-in or check-out dates.
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-5">
              {availability.map((cat) => (
                <div key={cat.categoryId} className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col justify-between gap-4 shadow-xs">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#F00018]">
                        {cat.accommodationType} · {cat.availableUnits} available
                      </span>
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> Up to {cat.maxAdults}A + {cat.maxChildren}C
                      </span>
                    </div>
                    <h3 className="text-lg font-bold text-[#050A32]">{cat.name}</h3>
                    <p className="text-xs text-slate-600 leading-relaxed">{cat.description}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {(cat.amenities || []).map((am: string) => (
                        <span key={am} className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                          {am}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="pt-4 border-t border-slate-100 flex items-end justify-between">
                    <div>
                      <div className="text-xs text-slate-500">
                        {formatINR(cat.nightlyRate)} / night × {cat.nights} night(s) + {cat.taxRatePercent}% GST
                      </div>
                      <div className="text-xl font-bold font-mono text-[#050A32]">{formatINR(cat.totalAmount)}</div>
                      {cat.advancePercent && cat.advancePercent < 100 && (
                        <div className="text-[11px] text-slate-500">
                          Pay {cat.advancePercent}% online ({formatINR(cat.advanceRequired)}) to confirm
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => setSelectedCategory(cat)}
                      className="px-4 py-2.5 rounded-xl bg-[#050A32] hover:bg-[#0d1552] text-white text-xs font-bold"
                    >
                      Select &amp; Book
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {selectedCategory && (
          <form onSubmit={submitBooking} className="bg-white rounded-2xl border-2 border-[#050A32] p-6 space-y-4 shadow-md">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-lg font-bold text-[#050A32]">Complete Your Booking — {selectedCategory.name}</h3>
                <p className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                  <Calendar className="w-3.5 h-3.5" /> {checkIn} to {checkOut} ({selectedCategory.nights} nights) · Total{' '}
                  <strong>{formatINR(selectedCategory.totalAmount)}</strong>
                  {selectedCategory.advancePercent ? ` · Payable Online (${selectedCategory.advancePercent}%): ` : ''}
                  {selectedCategory.advancePercent ? <strong>{formatINR(selectedCategory.advanceRequired)}</strong> : null}
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                <ShieldCheck className="w-4 h-4" /> Direct Best Rate
              </span>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Full Name *"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                required
                placeholder="Mobile Number (+91...) *"
                value={guestMobile}
                onChange={(e) => setGuestMobile(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
              <input
                type="email"
                placeholder="Email Address"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <textarea
              placeholder="Special requests (e.g. anniversary setup, early check-in, adventure packages)..."
              value={specialRequests}
              onChange={(e) => setSpecialRequests(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              rows={2}
            />
            {addons.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <div className="text-xs font-bold text-[#050A32] flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-[#F00018]" /> Add Camping &amp; Adventure Experiences (Optional)
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {addons.map((a) => {
                    const checked = selectedAddonIds.includes(a.id);
                    return (
                      <label
                        key={a.id}
                        className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 cursor-pointer ${
                          checked ? 'border-[#F00018] bg-red-50/40' : 'border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setSelectedAddonIds((prev) =>
                                e.target.checked ? [...prev, a.id] : prev.filter((id) => id !== a.id),
                              )
                            }
                          />
                          <div>
                            <div className="font-semibold text-slate-900">{a.name}</div>
                            <div className="text-[11px] text-slate-500 capitalize">{a.pricing_unit.replace('_', ' ')}</div>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-[#050A32]">{formatINR(a.price)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Payment Option Toggle: Advance vs Full Payment */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold text-[#050A32]">Payment Preference</div>
              <div className="grid sm:grid-cols-2 gap-2 text-xs">
                <label
                  className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer ${
                    paymentOption === 'full' ? 'border-[#F00018] bg-red-50/40' : 'border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span className="flex items-center gap-2 font-semibold text-slate-900">
                    <input
                      type="radio"
                      name="paymentOption"
                      checked={paymentOption === 'full'}
                      onChange={() => setPaymentOption('full')}
                      className="accent-[#F00018]"
                    />
                    Pay 100% Full Amount Now
                  </span>
                  <span className="font-mono font-bold text-[#050A32]">{formatINR(selectedCategory.totalAmount)}</span>
                </label>
                {selectedCategory.advancePercent < 100 && (
                  <label
                    className={`p-3 rounded-xl border flex items-center justify-between cursor-pointer ${
                      paymentOption === 'advance' ? 'border-[#F00018] bg-red-50/40' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-semibold text-slate-900">
                      <input
                        type="radio"
                        name="paymentOption"
                        checked={paymentOption === 'advance'}
                        onChange={() => setPaymentOption('advance')}
                        className="accent-[#F00018]"
                      />
                      Pay {selectedCategory.advancePercent}% Advance Now
                    </span>
                    <span className="font-mono font-bold text-[#050A32]">{formatINR(selectedCategory.advanceRequired)}</span>
                  </label>
                )}
              </div>
            </div>

            {/* Mandatory Policy & Adventure Waiver Acceptance Checkbox */}
            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                required
                checked={policyAccepted}
                onChange={(e) => setPolicyAccepted(e.target.checked)}
                className="mt-0.5 accent-[#F00018]"
              />
              <span>
                I have read and agree to the{' '}
                <Link href="/terms" target="_blank" className="font-semibold text-[#050A32] underline hover:text-[#F00018]">
                  Terms &amp; Conditions
                </Link>
                ,{' '}
                <Link href="/refund-policy" target="_blank" className="font-semibold text-[#050A32] underline hover:text-[#F00018]">
                  Cancellation &amp; Refund Policy
                </Link>{' '}
                (3 days: 100% penalty · 7 days: 75% · 15 days: 50% · 999 days: 25%), and{' '}
                <Link href="/privacy" target="_blank" className="font-semibold text-[#050A32] underline hover:text-[#F00018]">
                  Privacy Policy
                </Link>
                , including adventure safety waiver requirements.
              </span>
            </label>

            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setSelectedCategory(null)} className="px-4 py-2.5 rounded-xl border text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || paying || !policyAccepted}
                className="px-6 py-2.5 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white font-bold text-sm disabled:opacity-50"
              >
                {submitting
                  ? 'Creating Booking...'
                  : gatewayConfigured
                    ? 'Proceed to Secure Razorpay Payment'
                    : 'Confirm Reservation Request'}
              </button>
            </div>
          </form>
        )}
      </main>

      {/* Razorpay-KYC-Ready Footer with Mandatory Legal Policy Links */}
      <footer className="bg-[#050A32] text-slate-300 mt-12">
        <div className="max-w-5xl mx-auto px-4 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div className="text-center sm:text-left space-y-1">
            <div>
              <strong className="text-white">RED RUSH VENTURES</strong> · GSTIN: <code>36COBPK6401E1ZD</code>
            </div>
            <div>Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana – 501121</div>
            <div>+91 95584 87878 · Booking@redrushadventureresort.com</div>
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-4 font-semibold">
            <Link href="/terms" className="hover:text-white transition">Terms &amp; Conditions</Link>
            <Link href="/refund-policy" className="hover:text-white transition">Cancellation &amp; Refund Policy</Link>
            <Link href="/privacy" className="hover:text-white transition">Privacy Policy</Link>
            <Link href="/contact" className="hover:text-white transition">Contact Us</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
