'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, API_BASE, getStoredToken, formatINR, formatDate } from '@/lib/api';
import {
  Landmark,
  TrendingUp,
  Receipt,
  FileSpreadsheet,
  Plus,
  CheckCircle2,
  BookOpen,
  Wallet,
} from 'lucide-react';

export default function AccountingPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'pnl' | 'expenses' | 'arap' | 'ledger'>('pnl');
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const defaultPropId =
    selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const [expForm, setExpForm] = useState({
    category: 'utilities',
    vendorName: '',
    vendorGstin: '',
    description: '',
    subtotalAmount: 0,
    gstAmount: 0,
    paymentMethod: 'bank_transfer',
    paymentStatus: 'paid' as 'paid' | 'unpaid',
    expenseDate: new Date().toISOString().slice(0, 10),
  });

  const [jvForm, setJvForm] = useState({
    narration: '',
    debitAccountId: '',
    creditAccountId: '',
    amount: 0,
  });

  const { data: overview } = useQuery({
    queryKey: ['accounting-overview', selectedPropertyId, from, to],
    queryFn: () => apiFetch(`/accounting/overview?propertyId=${selectedPropertyId}&from=${from}&to=${to}`),
    enabled: Boolean(user),
  });

  const { data: expensesData } = useQuery({
    queryKey: ['accounting-expenses', selectedPropertyId],
    queryFn: () => apiFetch(`/accounting/expenses?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user) && (tab === 'expenses' || tab === 'arap'),
  });

  const { data: accountsData } = useQuery({
    queryKey: ['accounting-accounts'],
    queryFn: () => apiFetch('/accounting/accounts'),
    enabled: Boolean(user) && tab === 'ledger',
  });

  const { data: journalsData } = useQuery({
    queryKey: ['accounting-journals', selectedPropertyId],
    queryFn: () => apiFetch(`/accounting/journals?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user) && tab === 'ledger',
  });

  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ['accounting-overview'] });
    qc.invalidateQueries({ queryKey: ['accounting-expenses'] });
    qc.invalidateQueries({ queryKey: ['accounting-accounts'] });
    qc.invalidateQueries({ queryKey: ['accounting-journals'] });
  };

  const createExpMut = useMutation({
    mutationFn: () =>
      apiFetch('/accounting/expenses', {
        method: 'POST',
        body: { ...expForm, propertyId: defaultPropId },
      }),
    onSuccess: (res: any) => {
      refreshAll();
      setErrorMsg('');
      setExpForm({
        category: 'utilities',
        vendorName: '',
        vendorGstin: '',
        description: '',
        subtotalAmount: 0,
        gstAmount: 0,
        paymentMethod: 'bank_transfer',
        paymentStatus: 'paid',
        expenseDate: new Date().toISOString().slice(0, 10),
      });
      setBanner(`Expense ${res.expense.expense_number} recorded & posted to General Ledger.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to record expense'),
  });

  const payBillMut = useMutation({
    mutationFn: ({ id, method }: { id: string; method: string }) =>
      apiFetch(`/accounting/expenses/${id}/pay`, { method: 'PATCH', body: { paymentMethod: method } }),
    onSuccess: (res: any) => {
      refreshAll();
      setErrorMsg('');
      setBanner(`Vendor bill ${res.expense.expense_number} settled & AP journal voucher posted.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to settle bill'),
  });

  const createJvMut = useMutation({
    mutationFn: () =>
      apiFetch('/accounting/journals', {
        method: 'POST',
        body: {
          propertyId: defaultPropId,
          narration: jvForm.narration,
          lines: [
            { accountId: jvForm.debitAccountId, debitAmount: Number(jvForm.amount), creditAmount: 0 },
            { accountId: jvForm.creditAccountId, debitAmount: 0, creditAmount: Number(jvForm.amount) },
          ],
        },
      }),
    onSuccess: (res: any) => {
      refreshAll();
      setErrorMsg('');
      setJvForm({ narration: '', debitAccountId: '', creditAccountId: '', amount: 0 });
      setBanner(`Double-entry Journal Voucher ${res.journal.entry_number} posted.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to post journal entry'),
  });

  const downloadTally = async () => {
    const token = getStoredToken();
    const res = await fetch(
      `${API_BASE}/pms/compliance/tally-export?propertyId=${selectedPropertyId}&from=${from}&to=${to}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `redrush-tally-vouchers-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const pnl = overview?.pnl;
  const gst = overview?.gst;
  const bal = overview?.balanceSnapshot;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <Landmark className="w-6 h-6 text-[#F00018] shrink-0" /> Accounting, Cash Flow &amp; General Ledger
              </h1>
              <p className="text-sm text-slate-500">
                Complete resort Profit &amp; Loss, cash flow by mode, GST Output vs. ITC, Expenses &amp; Vendor Bills (AP), Guest Receivables (AR), and Double-Entry Journals.
              </p>
            </div>
            <button
              onClick={downloadTally}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-bold whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4 shrink-0" /> Tally Prime CSV
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
              {[
                { id: 'pnl', label: 'P&L & Cash Flow', icon: TrendingUp },
                { id: 'expenses', label: 'Expenses & Bills', icon: Receipt },
                { id: 'arap', label: 'AR / AP Aging', icon: Wallet },
                { id: 'ledger', label: 'COA & Journals', icon: BookOpen },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id as any)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                      tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" /> {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Period Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="font-semibold text-slate-700">Financial Reporting Period</div>
          <div className="flex items-center gap-2">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono" />
            <span>to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono" />
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">{errorMsg}</div>
        )}

        {/* TAB 1: P&L, CASH FLOW & GST */}
        {tab === 'pnl' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] uppercase font-semibold text-slate-500">Net Revenue</div>
                <div className="text-xl font-bold font-mono text-[#050A32] mt-1">{formatINR(pnl?.netRevenue)}</div>
                <div className="text-[11px] text-slate-400">Rooms + POS + Activities</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] uppercase font-semibold text-slate-500">Total Expenses</div>
                <div className="text-xl font-bold font-mono text-[#F00018] mt-1">{formatINR(pnl?.totalExpenses)}</div>
                <div className="text-[11px] text-slate-400">OpEx + Channel Comm</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] uppercase font-semibold text-slate-500">Net Profit</div>
                <div className={`text-xl font-bold font-mono mt-1 ${Number(pnl?.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {formatINR(pnl?.netProfit)}
                </div>
                <div className="text-[11px] text-slate-400">Margin: {pnl?.profitMarginPercent ?? 0}%</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] uppercase font-semibold text-slate-500">Receivables (AR)</div>
                <div className="text-xl font-bold font-mono text-amber-700 mt-1">{formatINR(bal?.accountsReceivable)}</div>
                <div className="text-[11px] text-slate-400">Open Guest Balances</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] uppercase font-semibold text-slate-500">Payables (AP)</div>
                <div className="text-xl font-bold font-mono text-indigo-700 mt-1">{formatINR(bal?.accountsPayable)}</div>
                <div className="text-[11px] text-slate-400">Unpaid Vendor Bills</div>
              </div>
            </div>

            <div className="grid lg:grid-cols-3 gap-5">
              {/* P&L Statement */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-bold text-slate-900 text-sm">Profit &amp; Loss Statement</h2>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between"><span>Room &amp; Accommodation Revenue</span><span className="font-mono font-semibold">{formatINR(pnl?.roomRevenue)}</span></div>
                  <div className="flex justify-between"><span>Restaurant &amp; POS Revenue</span><span className="font-mono font-semibold">{formatINR(pnl?.posRevenue)}</span></div>
                  <div className="flex justify-between"><span>Adventure &amp; Activity Revenue</span><span className="font-mono font-semibold">{formatINR(pnl?.activityRevenue)}</span></div>
                  <div className="flex justify-between text-red-600"><span>Less: Refunds</span><span className="font-mono">-{formatINR(pnl?.refunds)}</span></div>
                  <div className="flex justify-between font-bold border-t pt-2 text-[#050A32]"><span>Net Revenue</span><span className="font-mono">{formatINR(pnl?.netRevenue)}</span></div>
                  <div className="flex justify-between text-slate-600 pt-1"><span>Operating &amp; Store Expenses</span><span className="font-mono">-{formatINR(pnl?.operatingExpenses)}</span></div>
                  <div className="flex justify-between text-slate-600"><span>OTA &amp; B2B Commissions</span><span className="font-mono">-{formatINR(pnl?.channelCommissions)}</span></div>
                  <div className="flex justify-between font-bold text-sm border-t pt-2 text-emerald-700"><span>Net Operating Profit</span><span className="font-mono">{formatINR(pnl?.netProfit)}</span></div>
                </div>
              </div>

              {/* Cash Flow by Payment Mode */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-bold text-slate-900 text-sm">Resort Cash Flow (Collected by Mode)</h2>
                <div className="space-y-2 text-xs">
                  {(overview?.cashFlowByMethod || []).length === 0 ? (
                    <p className="text-slate-400 py-4 text-center">No collected payments in this period.</p>
                  ) : (
                    overview.cashFlowByMethod.map((cf: any) => (
                      <div key={cf.payment_method} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 border border-slate-100">
                        <span className="uppercase font-semibold text-slate-700">{cf.payment_method.replace(/_/g, ' ')}</span>
                        <span className="font-mono font-bold text-[#050A32]">{formatINR(cf.total)}</span>
                      </div>
                    ))
                  )}
                  <div className="pt-2 border-t flex justify-between text-slate-500">
                    <span>Store Inventory Asset Value</span>
                    <span className="font-mono font-bold text-slate-900">{formatINR(bal?.inventoryAssetValuation)}</span>
                  </div>
                </div>
              </div>

              {/* GST Summary (GSTR-1 / GSTR-3B) */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-bold text-slate-900 text-sm">India GST Summary (GSTR-1 / 3B)</h2>
                <div className="space-y-2 text-xs">
                  <div className="flex justify-between"><span>Output CGST Collected</span><span className="font-mono font-semibold">{formatINR(gst?.outputCgst)}</span></div>
                  <div className="flex justify-between"><span>Output SGST Collected</span><span className="font-mono font-semibold">{formatINR(gst?.outputSgst)}</span></div>
                  <div className="flex justify-between font-bold border-t pt-2"><span>Total Output GST Liability</span><span className="font-mono">{formatINR(gst?.outputTaxTotal)}</span></div>
                  <div className="flex justify-between text-emerald-700"><span>Less: Input Tax Credit (ITC on Bills)</span><span className="font-mono">-{formatINR(gst?.inputTaxCredit)}</span></div>
                  <div className="flex justify-between font-bold text-sm border-t pt-2 text-[#F00018]"><span>Net GST Payable</span><span className="font-mono">{formatINR(gst?.netGstPayable)}</span></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: EXPENSES & VENDOR BILLS */}
        {tab === 'expenses' && (
          <div className="grid lg:grid-cols-5 gap-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createExpMut.mutate();
              }}
              className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
            >
              <h2 className="font-bold text-slate-900 text-sm flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#F00018]" /> Record Expense / Vendor Bill
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} className="px-3 py-2 rounded-lg border text-xs">
                  <option value="food_cogs">Food / F&amp;B COGS</option>
                  <option value="utilities">Utilities &amp; Power</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="payroll">Staff Payroll</option>
                  <option value="marketing">Marketing</option>
                  <option value="operating">General Operating</option>
                </select>
                <input type="date" value={expForm.expenseDate} onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })} className="px-3 py-2 rounded-lg border text-xs" />
              </div>
              <input required placeholder="Vendor / Payee Name *" value={expForm.vendorName} onChange={(e) => setExpForm({ ...expForm, vendorName: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <input placeholder="Vendor GSTIN (for ITC)" value={expForm.vendorGstin} onChange={(e) => setExpForm({ ...expForm, vendorGstin: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs font-mono" />
              <input required placeholder="Description *" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-semibold text-slate-500">Taxable Subtotal (INR)</label>
                  <input type="number" required min="1" value={expForm.subtotalAmount || ''} onChange={(e) => setExpForm({ ...expForm, subtotalAmount: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-slate-500">Input GST (INR)</label>
                  <input type="number" min="0" value={expForm.gstAmount || ''} onChange={(e) => setExpForm({ ...expForm, gstAmount: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select value={expForm.paymentStatus} onChange={(e) => setExpForm({ ...expForm, paymentStatus: e.target.value as any })} className="px-3 py-2 rounded-lg border text-xs font-semibold">
                  <option value="paid">Paid Immediately</option>
                  <option value="unpaid">Unpaid (Accounts Payable)</option>
                </select>
                <select value={expForm.paymentMethod} onChange={(e) => setExpForm({ ...expForm, paymentMethod: e.target.value })} disabled={expForm.paymentStatus === 'unpaid'} className="px-3 py-2 rounded-lg border text-xs">
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="upi">UPI</option>
                  <option value="cash">Cash</option>
                  <option value="card">Card</option>
                </select>
              </div>
              <button type="submit" disabled={createExpMut.isPending} className="w-full py-2.5 rounded-xl bg-[#F00018] text-white text-xs font-bold">
                {createExpMut.isPending ? 'Posting...' : 'Record Expense & Auto-Post Journal'}
              </button>
            </form>

            <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Ref &amp; Date</th>
                    <th className="px-3 py-2.5">Vendor &amp; Description</th>
                    <th className="px-3 py-2.5 text-right">Total</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(expensesData?.expenses || []).length === 0 ? (
                    <tr><td colSpan={5} className="p-8 text-center text-slate-400">No expenses or vendor bills recorded yet.</td></tr>
                  ) : (
                    expensesData.expenses.map((e: any) => (
                      <tr key={e.id}>
                        <td className="px-3 py-2.5 font-mono">
                          <div className="font-bold text-[#050A32]">{e.expense_number}</div>
                          <div className="text-[10px] text-slate-400">{formatDate(e.expense_date)}</div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-slate-900">{e.vendor_name}</div>
                          <div className="text-slate-500">{e.description}</div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold">{formatINR(e.total_amount)}</td>
                        <td className="px-3 py-2.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${e.payment_status === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                            {e.payment_status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {e.payment_status === 'unpaid' && (
                            <button
                              onClick={() => payBillMut.mutate({ id: e.id, method: 'bank_transfer' })}
                              className="px-2.5 py-1 rounded-lg bg-[#050A32] text-white font-semibold"
                            >
                              Mark Paid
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
        )}

        {/* TAB 3: AR / AP AGING */}
        {tab === 'arap' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 overflow-x-auto">
              <h2 className="font-bold text-slate-900 text-sm">Accounts Receivable (Open Guest &amp; B2B Balances)</h2>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                  <tr><th className="p-2">Booking</th><th className="p-2">Guest</th><th className="p-2 text-right">Balance Due</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(overview?.receivables || []).map((r: any) => (
                    <tr key={r.id}>
                      <td className="p-2 font-mono font-semibold text-[#050A32]">{r.booking_reference}</td>
                      <td className="p-2">{r.guest_name} <span className="text-slate-400">({r.status})</span></td>
                      <td className="p-2 text-right font-mono font-bold text-[#F00018]">{formatINR(r.balance_due)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 overflow-x-auto">
              <h2 className="font-bold text-slate-900 text-sm">Accounts Payable (Unpaid Vendor &amp; GRN Bills)</h2>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                  <tr><th className="p-2">Bill #</th><th className="p-2">Vendor</th><th className="p-2 text-right">Amount</th><th className="p-2 text-right">Settle</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(overview?.payables || []).length === 0 ? (
                    <tr><td colSpan={4} className="p-6 text-center text-slate-400">All vendor bills are settled.</td></tr>
                  ) : (
                    overview.payables.map((ap: any) => (
                      <tr key={ap.id}>
                        <td className="p-2 font-mono font-semibold text-[#050A32]">{ap.expense_number}</td>
                        <td className="p-2">{ap.vendor_name}</td>
                        <td className="p-2 text-right font-mono font-bold">{formatINR(ap.total_amount)}</td>
                        <td className="p-2 text-right">
                          <button onClick={() => payBillMut.mutate({ id: ap.id, method: 'bank_transfer' })} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold">
                            Pay
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: CHART OF ACCOUNTS & DOUBLE-ENTRY JOURNALS */}
        {tab === 'ledger' && (
          <div className="space-y-6">
            <div className="grid lg:grid-cols-5 gap-6">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createJvMut.mutate();
                }}
                className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
              >
                <h2 className="font-bold text-slate-900 text-sm">Post Double-Entry Journal Voucher</h2>
                <input required placeholder="Narration (e.g. Cash deposited to HDFC Bank)" value={jvForm.narration} onChange={(e) => setJvForm({ ...jvForm, narration: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs" />
                <select required value={jvForm.debitAccountId} onChange={(e) => setJvForm({ ...jvForm, debitAccountId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                  <option value="">Debit Account (Dr) *</option>
                  {(accountsData?.accounts || []).map((a: any) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name} ({a.account_type})</option>
                  ))}
                </select>
                <select required value={jvForm.creditAccountId} onChange={(e) => setJvForm({ ...jvForm, creditAccountId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                  <option value="">Credit Account (Cr) *</option>
                  {(accountsData?.accounts || []).map((a: any) => (
                    <option key={a.id} value={a.id}>{a.code} — {a.name} ({a.account_type})</option>
                  ))}
                </select>
                <input type="number" required min="1" placeholder="Amount (INR) *" value={jvForm.amount || ''} onChange={(e) => setJvForm({ ...jvForm, amount: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
                <button type="submit" disabled={createJvMut.isPending} className="w-full py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold">
                  Post Balanced Journal Entry
                </button>
              </form>

              <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                <h2 className="font-bold text-slate-900 text-sm mb-3">Chart of Accounts (Trial Balance)</h2>
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                    <tr><th className="p-2">Code</th><th className="p-2">Account</th><th className="p-2">Type</th><th className="p-2 text-right">Debit</th><th className="p-2 text-right">Credit</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(accountsData?.accounts || []).map((a: any) => (
                      <tr key={a.id}>
                        <td className="p-2 font-mono font-bold text-[#050A32]">{a.code}</td>
                        <td className="p-2 font-medium">{a.name}</td>
                        <td className="p-2 uppercase text-[10px] text-slate-500">{a.account_type}</td>
                        <td className="p-2 text-right font-mono">{formatINR(a.total_debit)}</td>
                        <td className="p-2 text-right font-mono">{formatINR(a.total_credit)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Recent Journal Vouchers */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
              <h2 className="font-bold text-slate-900 text-sm mb-3">Recent Journal Vouchers</h2>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                  <tr><th className="p-2">JV #</th><th className="p-2">Date</th><th className="p-2">Narration</th><th className="p-2 text-right">Debit / Credit</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(journalsData?.journals || []).map((j: any) => (
                    <tr key={j.id}>
                      <td className="p-2 font-mono font-bold text-[#050A32]">{j.entry_number}</td>
                      <td className="p-2 font-mono">{formatDate(j.entry_date)}</td>
                      <td className="p-2">
                        <div className="font-medium text-slate-900">{j.narration}</div>
                        <div className="text-[10px] text-slate-500">
                          {(j.lines || []).map((l: any, idx: number) => (
                            <span key={idx} className="mr-2">
                              {Number(l.debitAmount) > 0 ? `Dr ${l.accountCode} (${formatINR(l.debitAmount)})` : `Cr ${l.accountCode} (${formatINR(l.creditAmount)})`}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="p-2 text-right font-mono font-bold">{formatINR(j.total_debit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
