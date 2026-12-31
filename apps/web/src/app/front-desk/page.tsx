'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, API_BASE, getStoredToken, formatINR, formatDate } from '@/lib/api';
import {
  LogIn,
  LogOut,
  Receipt,
  CheckCircle2,
  Moon,
  FileSpreadsheet,
  Globe,
  ExternalLink,
  Split,
} from 'lucide-react';

export default function FrontDeskPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'desk' | 'night_audit' | 'compliance'>('desk');
  const [selectedResId, setSelectedResId] = useState<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('card');
  const [banner, setBanner] = useState('');
  const [auditDate, setAuditDate] = useState(new Date().toISOString().slice(0, 10));
  const [markNoShows, setMarkNoShows] = useState(true);

  const activePropId =
    selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const { data: resData } = useQuery({
    queryKey: ['front-desk-res', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/reservations?propertyId=${selectedPropertyId}`),
  });

  const { data: folioData } = useQuery({
    queryKey: ['guest-folio', selectedResId],
    queryFn: () => apiFetch(`/pms/reservations/${selectedResId}/folio`),
    enabled: Boolean(selectedResId),
  });

  const { data: auditPreview } = useQuery({
    queryKey: ['night-audit-preview', activePropId, auditDate],
    queryFn: () => apiFetch(`/pms/night-audit/preview?propertyId=${activePropId}&date=${auditDate}`),
    enabled: tab === 'night_audit' && Boolean(activePropId),
  });

  const { data: cformData } = useQuery({
    queryKey: ['cform-register', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/compliance/c-form?propertyId=${selectedPropertyId}`),
    enabled: tab === 'compliance',
  });

  const checkInMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/pms/reservations/${id}/checkin`, {
        method: 'POST',
        body: { idDocumentType: 'Aadhaar', idReferenceMasked: 'XXXX-9821' },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['front-desk-res'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setBanner('Guest checked in successfully and active folio opened.');
    },
  });

  const checkOutMut = useMutation({
    mutationFn: ({ id, amount }: { id: string; amount: number }) =>
      apiFetch(`/pms/reservations/${id}/checkout`, {
        method: 'POST',
        body: { paymentAmount: amount, paymentMethod },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['front-desk-res'] });
      qc.invalidateQueries({ queryKey: ['guest-folio'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      const invNums = (res.invoices || [res.invoice]).map((i: any) => i.invoice_number).join(', ');
      setBanner(`Checkout complete! Generated GST Invoice(s): ${invNums} & housekeeping task created.`);
    },
  });

  const splitMut = useMutation({
    mutationFn: ({ chargeId, bucket }: { chargeId: string; bucket: string }) =>
      apiFetch(`/pms/folio/charges/${chargeId}/bucket`, { method: 'PATCH', body: { bucket } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['guest-folio', selectedResId] });
      setBanner('Folio charge routed to split billing bucket.');
    },
  });

  const runAuditMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/night-audit/run', {
        method: 'POST',
        body: { propertyId: activePropId, businessDate: auditDate, markNoShows },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['night-audit-preview'] });
      setBanner(`Night Audit closed for ${auditDate}. Business date locked and cashier shift reconciled.`);
    },
    onError: (err: any) => setBanner(err.message || 'Night audit failed'),
  });

  const updateCFormMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/pms/compliance/c-form/${id}`, { method: 'PATCH', body: { cFormStatus: status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['cform-register'] }),
  });

  const downloadTallyCsv = async () => {
    const token = getStoredToken();
    const res = await fetch(
      `${API_BASE}/pms/compliance/tally-export?propertyId=${selectedPropertyId}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `redrush-tally-prime-vouchers.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reservations = resData?.reservations || [];
  const arrivals = reservations.filter((r: any) => ['confirmed', 'tentative'].includes(r.status));
  const inHouse = reservations.filter((r: any) => r.status === 'checked_in');

  // Split totals summary for selected folio
  const splitTotals = (folioData?.charges || []).reduce((acc: Record<string, number>, c: any) => {
    const b = c.folio_bucket || 'primary';
    acc[b] = (acc[b] || 0) + Number(c.total_amount);
    return acc;
  }, {});

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Front Desk, Night Audit &amp; Compliance</h1>
            <p className="text-sm text-slate-500">
              Check-ins, contactless pre-check-in links, split folios, EOD Night Audit rollover, FRRO C-Form &amp; Tally export.
            </p>
          </div>
          <div className="flex gap-1 bg-white p-1 rounded-xl border border-slate-200">
            {[
              { id: 'desk', label: 'Desk & Split Folios', icon: Split },
              { id: 'night_audit', label: 'Night Audit (EOD)', icon: Moon },
              { id: 'compliance', label: 'C-Form & Tally', icon: Globe },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold ${
                    tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {banner}
          </div>
        )}

        {tab === 'desk' && (
          <>
            <div className="grid lg:grid-cols-2 gap-6">
              {/* Expected Arrivals */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-slate-900 flex items-center justify-between">
                  <span>Expected Arrivals ({arrivals.length})</span>
                  <span className="text-xs font-normal text-slate-500">Contactless Pre-Check-in Ready</span>
                </h2>
                <div className="space-y-3">
                  {arrivals.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">No pending arrivals.</p>
                  ) : (
                    arrivals.map((r: any) => (
                      <div key={r.id} className="p-4 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-slate-900">{r.guest_name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {r.booking_reference} · Unit {r.rooms?.[0]?.roomNumber || 'TBD'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {formatDate(r.check_in_date)} → {formatDate(r.check_out_date)} · Balance {formatINR(r.balance_due)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            href={`/checkin/${r.booking_reference}`}
                            target="_blank"
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                            title="Open guest contactless pre-check-in & adventure waiver link"
                          >
                            <ExternalLink className="w-3.5 h-3.5" /> Pre-Check-in
                          </Link>
                          <button
                            onClick={() => checkInMut.mutate(r.id)}
                            disabled={checkInMut.isPending}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#050A32] hover:bg-[#0d1552] text-white text-xs font-semibold shrink-0"
                          >
                            <LogIn className="w-3.5 h-3.5" /> Check In
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* In-House Guests */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-slate-900 flex items-center justify-between">
                  <span>In-House Guests ({inHouse.length})</span>
                  <span className="text-xs font-normal text-slate-500">Active Folios</span>
                </h2>
                <div className="space-y-3">
                  {inHouse.length === 0 ? (
                    <p className="text-sm text-slate-500 py-6 text-center">No currently checked-in guests.</p>
                  ) : (
                    inHouse.map((r: any) => (
                      <div
                        key={r.id}
                        className={`p-4 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                          selectedResId === r.id ? 'border-[#F00018] bg-red-50/30' : 'border-slate-200'
                        }`}
                      >
                        <div>
                          <div className="font-semibold text-slate-900">{r.guest_name}</div>
                          <div className="text-xs font-mono text-slate-500">
                            {r.booking_reference} · Unit {r.rooms?.[0]?.roomNumber || '—'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            Checkout: {formatDate(r.check_out_date)} · Due: <strong>{formatINR(r.balance_due)}</strong>
                          </div>
                        </div>
                        <button
                          onClick={() => setSelectedResId(r.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold"
                        >
                          <Receipt className="w-3.5 h-3.5" /> Split Folio &amp; Checkout
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Selected Guest Folio & Split Billing Panel */}
            {selectedResId && folioData?.folio && (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Guest Folio {folioData.folio.folio_number} — {folioData.folio.guest_name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      Route any charge into Company (B2B GST), Personal, or Adventure Park sub-folios before final checkout.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                    >
                      <option value="card">Card</option>
                      <option value="upi">UPI</option>
                      <option value="cash">Cash</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
                    {folioData.folio.reservation_status === 'checked_in' && (
                      <button
                        onClick={() =>
                          checkOutMut.mutate({
                            id: selectedResId,
                            amount: Number(folioData.folio.balance_due),
                          })
                        }
                        disabled={checkOutMut.isPending}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-semibold"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Settle {formatINR(folioData.folio.balance_due)} &amp; Check Out
                      </button>
                    )}
                  </div>
                </div>

                {/* Split Bucket Summary Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  {['primary', 'company', 'personal', 'activities'].map((b) => (
                    <div key={b} className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="uppercase font-bold text-slate-500">{b} Folio</div>
                      <div className="font-mono font-bold text-sm text-[#050A32] mt-1">
                        {formatINR(splitTotals[b] || 0)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-slate-500 border-b border-slate-100">
                      <tr>
                        <th className="py-2">Charge Type</th>
                        <th className="py-2">Description</th>
                        <th className="py-2">Split Sub-Folio</th>
                        <th className="py-2 text-right">Tax</th>
                        <th className="py-2 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(folioData.charges || []).map((c: any) => (
                        <tr key={c.id}>
                          <td className="py-2.5 text-xs uppercase font-semibold text-slate-500">{c.charge_type}</td>
                          <td className="py-2.5 font-medium text-slate-900">{c.description}</td>
                          <td className="py-2.5">
                            <select
                              value={c.folio_bucket || 'primary'}
                              onChange={(e) => splitMut.mutate({ chargeId: c.id, bucket: e.target.value })}
                              className="px-2 py-1 rounded border border-slate-300 text-xs capitalize"
                            >
                              <option value="primary">Primary</option>
                              <option value="company">Company (B2B GST)</option>
                              <option value="personal">Personal</option>
                              <option value="activities">Activities</option>
                            </select>
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-xs">{formatINR(c.tax_amount)}</td>
                          <td className="py-2.5 text-right font-mono tabular-nums font-semibold">{formatINR(c.total_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </>
        )}

        {tab === 'night_audit' && (
          <div className="space-y-5">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Night Audit &amp; End-of-Day Rollover</h2>
                  <p className="text-xs text-slate-500">
                    Reconcile daily cashier shifts, verify occupied rooms, process no-shows, and lock the business date.
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="date"
                    value={auditDate}
                    onChange={(e) => setAuditDate(e.target.value)}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                  <label className="flex items-center gap-1.5 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={markNoShows}
                      onChange={(e) => setMarkNoShows(e.target.checked)}
                    />
                    Auto-mark past no-shows
                  </label>
                  <button
                    onClick={() => runAuditMut.mutate()}
                    disabled={auditPreview?.alreadyClosed || runAuditMut.isPending}
                    className="px-4 py-2 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-bold disabled:opacity-50"
                  >
                    {auditPreview?.alreadyClosed ? 'Date Already Closed' : 'Run Night Audit & Close Day'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Occupied Units</div>
                  <div className="text-xl font-bold font-mono text-[#050A32] mt-1">
                    {auditPreview?.inHouseRooms?.length ?? 0}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Cash Collected</div>
                  <div className="text-lg font-bold font-mono mt-1">
                    {formatINR(auditPreview?.cashierReconciliation?.cash)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">UPI Collected</div>
                  <div className="text-lg font-bold font-mono mt-1">
                    {formatINR(auditPreview?.cashierReconciliation?.upi)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">Card Collected</div>
                  <div className="text-lg font-bold font-mono mt-1">
                    {formatINR(auditPreview?.cashierReconciliation?.card)}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <div className="text-slate-500">POS Sales Today</div>
                  <div className="text-lg font-bold font-mono text-[#F00018] mt-1">
                    {formatINR(auditPreview?.cashierReconciliation?.posSalesTotal)}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase text-slate-500 mb-2">Closed Business Dates History</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-left text-slate-500">
                      <tr>
                        <th className="p-2.5">Business Date</th>
                        <th className="p-2.5">Property</th>
                        <th className="p-2.5">Occupied</th>
                        <th className="p-2.5">No-Shows</th>
                        <th className="p-2.5 text-right">Room Rev Posted</th>
                        <th className="p-2.5">Closed By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(auditPreview?.history || []).length === 0 ? (
                        <tr>
                          <td colSpan={6} className="p-4 text-center text-slate-400">No Night Audits closed yet.</td>
                        </tr>
                      ) : (
                        auditPreview.history.map((h: any) => (
                          <tr key={h.id}>
                            <td className="p-2.5 font-mono font-semibold">{formatDate(h.business_date)}</td>
                            <td className="p-2.5">{h.property_name}</td>
                            <td className="p-2.5 font-mono">{h.rooms_occupied}</td>
                            <td className="p-2.5 font-mono">{h.no_shows_marked}</td>
                            <td className="p-2.5 text-right font-mono font-semibold">{formatINR(h.room_revenue_posted)}</td>
                            <td className="p-2.5 text-slate-500">{h.run_by_name}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'compliance' && (
          <div className="space-y-5">
            {/* Tally Prime Export Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-600" /> Tally Prime Accounting Export &amp; Dynamic India GST Slabs
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Dynamic GST automatically applies 12% (≤ ₹7,500/night) or 18% (&gt; ₹7,500/night) on post-discount tariffs. Export GST-ready Sales Vouchers directly for Tally Prime.
                </p>
              </div>
              <button
                onClick={downloadTallyCsv}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" /> Export Tally Prime CSV
              </button>
            </div>

            {/* Contactless Pre-Check-in & FRRO C-Form Register */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Pre-Check-in, Digital Adventure Waivers &amp; FRRO C-Form Register</h2>
                <p className="text-xs text-slate-500">
                  Tracks signed digital adventure liability waivers and mandatory Indian FRRO Form-C submissions for foreign nationals.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                    <tr>
                      <th className="p-3">Booking Ref</th>
                      <th className="p-3">Guest &amp; Nationality</th>
                      <th className="p-3">ID / Passport</th>
                      <th className="p-3">Adventure Waiver</th>
                      <th className="p-3">FRRO C-Form Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(cformData?.submissions || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-6 text-center text-slate-400">
                          No guest pre-check-in submissions yet. Share a booking&apos;s Pre-Check-in link from the Desk tab.
                        </td>
                      </tr>
                    ) : (
                      cformData.submissions.map((s: any) => (
                        <tr key={s.id}>
                          <td className="p-3 font-mono font-semibold text-[#050A32]">{s.booking_reference}</td>
                          <td className="p-3">
                            <div className="font-semibold text-slate-900">{s.guest_name}</div>
                            <div className="text-slate-500">{s.nationality}</div>
                          </td>
                          <td className="p-3 font-mono">
                            {s.id_document_type}: {s.id_number_masked}
                            {s.passport_number && <div>Passport: {s.passport_number}</div>}
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold">
                              Signed by {s.waiver_signature_name}
                            </span>
                          </td>
                          <td className="p-3">
                            {s.is_foreign_national ? (
                              <select
                                value={s.c_form_status}
                                onChange={(e) => updateCFormMut.mutate({ id: s.id, status: e.target.value })}
                                className="px-2 py-1 rounded border border-amber-300 bg-amber-50 text-xs font-semibold"
                              >
                                <option value="pending_submission">Pending FRRO C-Form</option>
                                <option value="submitted">Submitted to FRRO</option>
                              </select>
                            ) : (
                              <span className="text-slate-400">Not required (Indian)</span>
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
        )}
      </div>
    </AppShell>
  );
}
