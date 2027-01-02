'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import {
  Banknote,
  ArrowDownUp,
  CheckCircle2,
  AlertTriangle,
  Clock,
  CreditCard,
  ShoppingBag,
  Landmark,
  Receipt,
  Lock,
  Unlock,
} from 'lucide-react';

export default function CashierPage() {
  const { user, selectedPropertyId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const canAccessCashier = hasPermission('pos:view') || hasPermission('dashboard:financial_visibility') || hasPermission('reports:view');
  const defaultPropId = selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [openingFloat, setOpeningFloat] = useState(2000);
  const [movType, setMovType] = useState<'cash_in' | 'cash_out' | 'safe_drop'>('cash_in');
  const [movAmt, setMovAmt] = useState(0);
  const [movReason, setMovReason] = useState('');
  const [actualCashCount, setActualCashCount] = useState(0);
  const [closingNotes, setClosingNotes] = useState('');
  const [collectTarget, setCollectTarget] = useState<any>(null);
  const [collectAmt, setCollectAmt] = useState(0);
  const [collectMethod, setCollectMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer'>('cash');

  const today = new Date().toISOString().slice(0, 10);
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10);

  const { data: shiftsData } = useQuery({
    queryKey: ['cashier-shifts', selectedPropertyId],
    queryFn: () => apiFetch(`/pos/shifts?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user) && canAccessCashier,
  });

  const { data: overviewData } = useQuery({
    queryKey: ['cashier-overview', selectedPropertyId, monthStart, today],
    queryFn: () => apiFetch(`/accounting/overview?propertyId=${selectedPropertyId}&from=${monthStart}&to=${today}`),
    enabled: Boolean(user) && canAccessCashier,
  });

  const activeShift = shiftsData?.activeShift || null;

  const openShiftMut = useMutation({
    mutationFn: () =>
      apiFetch('/pos/shifts/open', {
        method: 'POST',
        body: { propertyId: defaultPropId, openingFloat: Number(openingFloat || 0) },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['cashier-shifts'] });
      qc.invalidateQueries({ queryKey: ['pos-shifts'] });
      setErrorMsg('');
      setBanner(`Cashier shift ${res.shift.shift_code} opened with float ${formatINR(res.shift.opening_float)}.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not open cashier shift'),
  });

  const drawerMovMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pos/shifts/${activeShift.id}/movement`, {
        method: 'POST',
        body: { movementType: movType, amount: Number(movAmt), reason: movReason },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cashier-shifts'] });
      qc.invalidateQueries({ queryKey: ['pos-shifts'] });
      setMovAmt(0);
      setMovReason('');
      setErrorMsg('');
      setBanner('Cash drawer movement logged.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to record drawer movement'),
  });

  const closeShiftMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pos/shifts/${activeShift.id}/close`, {
        method: 'POST',
        body: { actualCash: Number(actualCashCount), closingNotes },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['cashier-shifts'] });
      qc.invalidateQueries({ queryKey: ['pos-shifts'] });
      setClosingNotes('');
      setErrorMsg('');
      setBanner(
        `Shift ${res.shift.shift_code} closed · Expected ${formatINR(res.shift.expected_cash)} · Actual ${formatINR(res.shift.actual_cash)} · Variance ${formatINR(res.shift.variance)}.`,
      );
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to close shift'),
  });

  const collectPaymentMut = useMutation({
    mutationFn: () =>
      apiFetch(`/reservations/${collectTarget.id}/payments`, {
        method: 'POST',
        body: {
          amount: Number(collectAmt),
          method: collectMethod,
          notes: `Collected at Cashier Desk${activeShift ? ` (Shift ${activeShift.shift_code})` : ''}`,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['cashier-overview'] });
      qc.invalidateQueries({ queryKey: ['cashier-shifts'] });
      setErrorMsg('');
      setBanner(`Collected ${formatINR(collectAmt)} via ${collectMethod.toUpperCase()} for ${collectTarget.booking_reference}.`);
      setCollectTarget(null);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Payment collection failed'),
  });

  if (!canAccessCashier) {
    return (
      <AppShell>
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 max-w-lg mx-auto mt-10">
          <Banknote className="w-8 h-8 text-[#F00018] mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Cashier Desk Restricted</h1>
          <p className="text-sm text-slate-500">Your role does not include Cashier Desk permissions.</p>
        </div>
      </AppShell>
    );
  }

  const cashFlowByMode = overviewData?.cashFlowByMethod || [];
  const totalCollections = cashFlowByMode.reduce((s: number, m: any) => s + Number(m.total || 0), 0);
  const guestReceivables = overviewData?.receivables || [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <Banknote className="w-6 h-6 text-[#F00018] shrink-0" /> Cashier Desk &amp; Resort Cash Flow
              </h1>
              <p className="text-sm text-slate-500">
                Dedicated cashier workstation for shift float control, cash drawer movements, folio collections, and multi-mode reconciliation.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Link href="/pos" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50">
                <ShoppingBag className="w-4 h-4 text-[#F00018]" /> Open POS Terminal
              </Link>
              <Link href="/accounting" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#050A32] text-white text-xs font-bold hover:bg-slate-800">
                <Landmark className="w-4 h-4" /> Accounting Ledger
              </Link>
            </div>
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {errorMsg}
          </div>
        )}

        {/* Top KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs font-bold text-slate-500 uppercase">Active Shift</div>
            <div className="text-xl font-black text-slate-900 mt-1 flex items-center gap-2">
              {activeShift ? (
                <>
                  <Unlock className="w-4 h-4 text-emerald-600" /> {activeShift.shift_code}
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 text-amber-600" /> Closed
                </>
              )}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              {activeShift ? `Cashier: ${activeShift.cashier_name}` : 'Open a shift below to begin drawer tracking'}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs font-bold text-slate-500 uppercase">Opening Float</div>
            <div className="text-xl font-black text-[#050A32] mt-1 font-mono">
              {formatINR(activeShift?.opening_float || 0)}
            </div>
            <div className="text-xs text-slate-500 mt-1">Current shift starting cash</div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs font-bold text-slate-500 uppercase">MTD Total Collections</div>
            <div className="text-xl font-black text-emerald-700 mt-1 font-mono">{formatINR(totalCollections)}</div>
            <div className="text-xs text-slate-500 mt-1">Across Cash, UPI, Card &amp; Bank</div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4">
            <div className="text-xs font-bold text-slate-500 uppercase">Open Guest Folios</div>
            <div className="text-xl font-black text-[#F00018] mt-1">{guestReceivables.length}</div>
            <div className="text-xs text-slate-500 mt-1">Pending resort balance collections</div>
          </div>
        </div>

        {/* Shift & Cash Drawer Control */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#F00018]" /> Cashier Shift &amp; Drawer Reconciliation
            </h2>

            {!activeShift ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  openShiftMut.mutate();
                }}
                className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200"
              >
                <div className="text-xs font-semibold text-slate-700">Open New Cashier Shift</div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    value={openingFloat}
                    onChange={(e) => setOpeningFloat(Number(e.target.value))}
                    placeholder="Opening Cash Float (INR)"
                    className="flex-1 min-w-[160px] px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono bg-white"
                  />
                  <button
                    type="submit"
                    disabled={openShiftMut.isPending}
                    className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold whitespace-nowrap"
                  >
                    Open Shift
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    drawerMovMut.mutate();
                  }}
                  className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3"
                >
                  <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <ArrowDownUp className="w-3.5 h-3.5 text-[#050A32]" /> Record Cash Drawer Movement
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <select
                      value={movType}
                      onChange={(e) => setMovType(e.target.value as any)}
                      className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-semibold"
                    >
                      <option value="cash_in">Cash In (Float Top-up)</option>
                      <option value="cash_out">Cash Out (Petty Expense)</option>
                      <option value="safe_drop">Safe Drop</option>
                    </select>
                    <input
                      type="number"
                      min="1"
                      required
                      value={movAmt || ''}
                      onChange={(e) => setMovAmt(Number(e.target.value))}
                      placeholder="Amount (INR)"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-mono"
                    />
                    <input
                      required
                      value={movReason}
                      onChange={(e) => setMovReason(e.target.value)}
                      placeholder="Reason / Voucher #"
                      className="px-2.5 py-2 rounded-lg border border-slate-300 bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={drawerMovMut.isPending}
                    className="px-3.5 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-bold"
                  >
                    Log Movement
                  </button>
                </form>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    closeShiftMut.mutate();
                  }}
                  className="p-4 rounded-xl bg-amber-50/70 border border-amber-200 space-y-3"
                >
                  <div className="text-xs font-bold text-amber-950">Close &amp; Reconcile Shift ({activeShift.shift_code})</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <input
                      type="number"
                      min="0"
                      required
                      value={actualCashCount || ''}
                      onChange={(e) => setActualCashCount(Number(e.target.value))}
                      placeholder="Counted Physical Cash (INR)"
                      className="px-2.5 py-2 rounded-lg border border-amber-300 bg-white font-mono"
                    />
                    <input
                      value={closingNotes}
                      onChange={(e) => setClosingNotes(e.target.value)}
                      placeholder="Handover notes (optional)"
                      className="px-2.5 py-2 rounded-lg border border-amber-300 bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={closeShiftMut.isPending}
                    className="px-3.5 py-1.5 rounded-lg bg-[#F00018] text-white text-xs font-bold"
                  >
                    Close &amp; Post Shift Variance
                  </button>
                </form>
              </div>
            )}
          </div>

          {/* Cash Flow by Payment Mode */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <h2 className="font-bold text-slate-900 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-[#050A32]" /> Resort Cash Flow by Payment Mode (MTD)
            </h2>
            <div className="space-y-2.5">
              {cashFlowByMode.length === 0 ? (
                <div className="text-xs text-slate-400 py-6 text-center">No collections recorded for this period yet.</div>
              ) : (
                cashFlowByMode.map((m: any) => (
                  <div key={m.payment_method} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                    <span className="font-bold uppercase text-slate-700">{(m.payment_method || 'other').replace('_', ' ')}</span>
                    <div className="text-right">
                      <span className="font-mono font-black text-slate-900">{formatINR(m.total)}</span>
                      <span className="text-slate-400 ml-2">({m.count} txns)</span>
                    </div>
                  </div>
                ))
              )}
            </div>

            {shiftsData?.shifts?.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-xs font-bold text-slate-600 uppercase">Recent Cashier Shifts</div>
                <div className="space-y-1.5 max-h-44 overflow-y-auto">
                  {shiftsData.shifts.slice(0, 5).map((s: any) => (
                    <div key={s.id} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50">
                      <div>
                        <span className="font-mono font-bold text-slate-800">{s.shift_code}</span>
                        <span className="text-slate-500 ml-2">{s.cashier_name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${s.status === 'open' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'}`}>
                          {s.status}
                        </span>
                        <span className="font-mono font-bold text-slate-900">{formatINR(s.expected_cash ?? s.opening_float)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Open Guest Folios for Collection */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#F00018]" /> Open Guest Folios &amp; Pending Collections
          </h2>
          {guestReceivables.length === 0 ? (
            <div className="text-xs text-slate-400 py-6 text-center">All guest folios are settled.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                  <tr>
                    <th className="p-2.5">Booking Ref</th>
                    <th className="p-2.5">Guest</th>
                    <th className="p-2.5">Property</th>
                    <th className="p-2.5 text-right">Total</th>
                    <th className="p-2.5 text-right">Paid</th>
                    <th className="p-2.5 text-right">Balance Due</th>
                    <th className="p-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {guestReceivables.map((r: any) => (
                    <tr key={r.id}>
                      <td className="p-2.5 font-mono font-bold text-slate-800">{r.booking_reference}</td>
                      <td className="p-2.5 font-semibold text-slate-900">{r.guest_name}</td>
                      <td className="p-2.5 text-slate-500">{r.property_name}</td>
                      <td className="p-2.5 text-right font-mono">{formatINR(r.total_amount)}</td>
                      <td className="p-2.5 text-right font-mono text-emerald-700">{formatINR(r.paid_amount)}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-[#F00018]">{formatINR(r.balance_due)}</td>
                      <td className="p-2.5 text-right">
                        <button
                          onClick={() => {
                            setCollectTarget(r);
                            setCollectAmt(Number(r.balance_due));
                          }}
                          className="px-3 py-1 rounded-lg bg-[#050A32] text-white font-bold hover:bg-slate-800"
                        >
                          Collect Payment
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {collectTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
              <h3 className="font-bold text-slate-900">Collect Folio Payment — {collectTarget.booking_reference}</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  collectPaymentMut.mutate();
                }}
                className="space-y-3 text-xs"
              >
                <div>
                  <label className="font-semibold text-slate-600">Amount (INR)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={collectAmt}
                    onChange={(e) => setCollectAmt(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border font-mono text-sm mt-1"
                  />
                </div>
                <div>
                  <label className="font-semibold text-slate-600">Payment Method</label>
                  <select
                    value={collectMethod}
                    onChange={(e) => setCollectMethod(e.target.value as any)}
                    className="w-full px-3 py-2 rounded-lg border font-semibold mt-1"
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                  </select>
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setCollectTarget(null)} className="px-4 py-2 rounded-lg border">Cancel</button>
                  <button type="submit" disabled={collectPaymentMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white font-bold">
                    Record Collection
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
