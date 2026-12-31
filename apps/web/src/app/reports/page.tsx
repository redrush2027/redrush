'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, API_BASE, getStoredToken } from '@/lib/api';
import { BarChart3, Download, Printer } from 'lucide-react';

const REPORT_TYPES = [
  { id: 'pms', label: 'PMS Reservations & Revenue' },
  { id: 'pos', label: 'POS & Outlet Sales' },
  { id: 'inventory', label: 'Inventory Valuation & Stock' },
  { id: 'hr', label: 'HR Attendance & Workforce' },
  { id: 'crm', label: 'CRM Leads & Pipeline' },
];

export default function ReportsPage() {
  const { selectedPropertyId } = useAuth();
  const [reportType, setReportType] = useState('pms');
  const [from, setFrom] = useState(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10));
  const [to, setTo] = useState(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));

  const { data, isLoading } = useQuery({
    queryKey: ['report', reportType, selectedPropertyId, from, to],
    queryFn: () =>
      apiFetch(`/reports/${reportType}?propertyId=${selectedPropertyId}&from=${from}&to=${to}`),
  });

  const downloadCsv = async () => {
    const token = getStoredToken();
    const res = await fetch(
      `${API_BASE}/reports/${reportType}?propertyId=${selectedPropertyId}&from=${from}&to=${to}&format=csv`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    );
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rentcot-${reportType}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const rows = data?.rows || [];
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-6 h-6 text-[#F00018]" /> Unified Management Reporting
            </h1>
            <p className="text-sm text-slate-500">
              Live database reports with property isolation, date filtering, CSV export, and print support.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={downloadCsv}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#050A32] text-white text-xs font-semibold"
            >
              <Download className="w-4 h-4" /> Export CSV / Excel
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
            >
              <Printer className="w-4 h-4" /> Print / PDF
            </button>
          </div>
        </div>

        {/* Report Selector & Date Range */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex flex-wrap gap-1.5">
            {REPORT_TYPES.map((rt) => (
              <button
                key={rt.id}
                onClick={() => setReportType(rt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  reportType === rt.id ? 'bg-[#F00018] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300" />
            <span>to</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300" />
          </div>
        </div>

        {/* Report Data Table */}
        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          {isLoading ? (
            <div className="p-8 text-center text-sm text-slate-500">Generating report...</div>
          ) : rows.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">No records match the selected date range and property.</div>
          ) : (
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-500 uppercase">
                <tr>
                  {columns.map((c) => (
                    <th key={c} className="px-4 py-3 whitespace-nowrap">
                      {c.replace(/_/g, ' ')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r: any, idx: number) => (
                  <tr key={idx} className="hover:bg-slate-50">
                    {columns.map((c) => (
                      <td key={c} className="px-4 py-2.5 whitespace-nowrap font-mono text-slate-700">
                        {r[c] === null || r[c] === undefined ? '—' : String(r[c])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </AppShell>
  );
}
