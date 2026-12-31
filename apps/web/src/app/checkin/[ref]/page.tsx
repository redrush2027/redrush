'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiFetch, formatDate } from '@/lib/api';
import { ShieldCheck, CheckCircle2, AlertCircle, FileSignature } from 'lucide-react';

export default function ContactlessPreCheckinPage() {
  const params = useParams();
  const bookingRef = String(params?.ref || '');

  const [reservation, setReservation] = useState<any>(null);
  const [submitted, setSubmitted] = useState<any>(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    guestName: '',
    mobile: '',
    email: '',
    idDocumentType: 'Aadhaar',
    idNumber: '',
    nationality: 'Indian',
    passportNumber: '',
    visaNumber: '',
    arrivingFrom: '',
    nextDestination: '',
    emergencyContactName: '',
    emergencyContactPhone: '',
    adventureWaiverAccepted: false,
    waiverSignatureName: '',
  });

  useEffect(() => {
    if (!bookingRef) return;
    apiFetch(`/public/pre-checkin/${encodeURIComponent(bookingRef)}`, { auth: false })
      .then((res) => {
        setReservation(res.reservation);
        setSubmitted(res.submission);
        setForm((f) => ({
          ...f,
          guestName: res.reservation.guest_name || '',
          mobile: res.reservation.guest_mobile || '',
          email: res.reservation.guest_email || '',
        }));
      })
      .catch((err) => setError(err.message || 'Booking reference not found'));
  }, [bookingRef]);

  const isForeign =
    form.nationality.trim().toLowerCase() !== 'indian' &&
    form.nationality.trim().toLowerCase() !== 'india';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch(`/public/pre-checkin/${encodeURIComponent(bookingRef)}`, {
        method: 'POST',
        auth: false,
        body: form,
      });
      setSubmitted(res.submission);
    } catch (err: any) {
      setError(err.message || 'Could not submit pre-check-in');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6FA] pb-12">
      <header className="bg-[#050A32] text-white py-5 px-4">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-4">
          <img
            src="/brands/red-rush/red-rush-original.png"
            alt="Red Rush Adventure Resort"
            className="h-12 object-contain"
          />
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
            <ShieldCheck className="w-4 h-4" /> Contactless Express Pre-Check-in
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 mt-8 space-y-6">
        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" /> {error}
          </div>
        )}

        {reservation && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-mono font-bold text-[#F00018]">{reservation.booking_reference}</div>
              <h1 className="text-xl font-bold text-[#050A32]">{reservation.property_name}</h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Stay: {formatDate(reservation.check_in_date)} → {formatDate(reservation.check_out_date)} · {reservation.adults} Adults, {reservation.children} Children
              </p>
            </div>
            {submitted && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold">
                <CheckCircle2 className="w-4 h-4" /> Express Pre-Check-in Completed
              </span>
            )}
          </div>
        )}

        {submitted ? (
          <div className="bg-white rounded-2xl border-2 border-emerald-500 p-8 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-600 mx-auto" />
            <h2 className="text-xl font-bold text-slate-900">You&apos;re All Set for Express Check-in!</h2>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Your guest registration and Red Rush Adventure Park liability waiver have been signed by{' '}
              <strong>{submitted.waiver_signature_name}</strong>. Show your booking reference{' '}
              <strong className="font-mono">{bookingRef}</strong> at reception or the park gate for instant access.
            </p>
          </div>
        ) : (
          reservation && (
            <form onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
              <h2 className="text-lg font-bold text-slate-900 border-b border-slate-100 pb-3">
                1. Guest Identification &amp; Registration
              </h2>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Full Name *</label>
                  <input
                    required
                    value={form.guestName}
                    onChange={(e) => setForm({ ...form, guestName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Nationality *</label>
                  <input
                    required
                    value={form.nationality}
                    onChange={(e) => setForm({ ...form, nationality: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Government ID Type *</label>
                  <select
                    value={form.idDocumentType}
                    onChange={(e) => setForm({ ...form, idDocumentType: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  >
                    <option value="Aadhaar">Aadhaar Card</option>
                    <option value="Passport">Passport</option>
                    <option value="Driving License">Driving License</option>
                    <option value="Voter ID">Voter ID</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">ID Number (Stored Masked) *</label>
                  <input
                    required
                    value={form.idNumber}
                    onChange={(e) => setForm({ ...form, idNumber: e.target.value })}
                    placeholder="Last 4 digits preserved securely"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>

              {isForeign && (
                <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-3">
                  <div className="text-xs font-bold text-amber-900">
                    Mandatory FRRO Form-C Details (Foreign Nationals)
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      required
                      placeholder="Passport Number *"
                      value={form.passportNumber}
                      onChange={(e) => setForm({ ...form, passportNumber: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm"
                    />
                    <input
                      required
                      placeholder="Indian Visa Number *"
                      value={form.visaNumber}
                      onChange={(e) => setForm({ ...form, visaNumber: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm"
                    />
                    <input
                      placeholder="Arriving From (City/Country)"
                      value={form.arrivingFrom}
                      onChange={(e) => setForm({ ...form, arrivingFrom: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm"
                    />
                    <input
                      placeholder="Next Destination"
                      value={form.nextDestination}
                      onChange={(e) => setForm({ ...form, nextDestination: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="pt-2 space-y-3">
                <h2 className="text-lg font-bold text-slate-900 border-b border-slate-100 pb-2 flex items-center gap-2">
                  <FileSignature className="w-5 h-5 text-[#F00018]" /> 2. Red Rush Adventure Park Liability Waiver
                </h2>
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                  I acknowledge that participating in outdoor resort and adventure activities (including zip-lining,
                  ATV quad trails, kayaking, archery, ropes courses, and lakeside glamping) involves inherent physical
                  risks. I agree to follow all safety instructions from Red Rush Ventures certified instructors and
                  assume full responsibility for myself and minor dependents in my booking party.
                </div>

                <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={form.adventureWaiverAccepted}
                    onChange={(e) => setForm({ ...form, adventureWaiverAccepted: e.target.checked })}
                    className="mt-1"
                  />
                  <span>I have read and accept the Red Rush Ventures Resort &amp; Adventure Park Safety &amp; Liability Waiver.</span>
                </label>

                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">
                    Digital Signature (Type Full Legal Name) *
                  </label>
                  <input
                    required
                    value={form.waiverSignatureName}
                    onChange={(e) => setForm({ ...form, waiverSignatureName: e.target.value })}
                    placeholder="Type your full name as electronic signature"
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm font-serif italic"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white font-bold text-sm transition"
              >
                {submitting ? 'Submitting Express Pre-Check-in...' : 'Complete Express Pre-Check-in & Sign Waiver'}
              </button>
            </form>
          )
        )}
      </main>
    </div>
  );
}
