'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR, formatDate } from '@/lib/api';
import {
  IndianRupee,
  TrendingUp,
  BedDouble,
  CalendarCheck,
  AlertTriangle,
  Utensils,
  Compass,
  Users,
  ArrowUpRight,
  Clock,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
} from 'recharts';

const PIE_COLORS = ['#050A32', '#F00018', '#2563EB', '#10B981', '#F59E0B'];

export default function DashboardPage() {
  const router = useRouter();
  const { user, loading, selectedPropertyId, hasPermission } = useAuth();
  const [range, setRange] = useState('last_30_days');
  const canViewDash = hasPermission('dashboard:view');

  useEffect(() => {
    if (!loading && user && !canViewDash) {
      if (hasPermission('kot:view') && !hasPermission('pos:view')) router.replace('/kitchen');
      else if (hasPermission('pos:view')) router.replace('/pos');
      else if (hasPermission('housekeeping:view') || hasPermission('pms:view')) router.replace('/board');
      else if (hasPermission('inventory:view')) router.replace('/inventory');
      else if (hasPermission('hrms:view')) router.replace('/hr');
      else if (hasPermission('crm:view')) router.replace('/crm');
      else if (hasPermission('reports:view')) router.replace('/reports');
    }
  }, [loading, user, canViewDash, hasPermission, router]);

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard-summary', selectedPropertyId, range],
    queryFn: () =>
      apiFetch(`/dashboard/summary?propertyId=${selectedPropertyId}&range=${range}`),
    enabled: Boolean(user && canViewDash),
  });

  const kpis = data?.kpis;

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header + Date Filters */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Executive Management Dashboard
            </h1>
            <p className="text-sm text-slate-500">
              Live database telemetry distinguishing booked, collected, outstanding, and net revenue.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 bg-white p-1 rounded-xl border border-slate-200">
            {[
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: 'last_7_days', label: '7D' },
              { id: 'last_30_days', label: '30D' },
              { id: 'this_month', label: 'This Month' },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setRange(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                  range === f.id
                    ? 'bg-[#050A32] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Operational Alerts Strip */}
        {data?.alerts?.length > 0 && (
          <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {data.alerts.map((al: any, idx: number) => (
              <Link
                key={idx}
                href={al.href}
                className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-medium transition hover:shadow-xs ${
                  al.severity === 'danger'
                    ? 'bg-red-50 border-red-200 text-red-900'
                    : al.severity === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                <span className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  {al.message}
                </span>
                <ArrowUpRight className="w-4 h-4 shrink-0 opacity-70" />
              </Link>
            ))}
          </div>
        )}

        {/* Primary Financial & Occupancy KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <KpiCard
            title="Net Collected Revenue"
            value={isLoading ? '...' : formatINR(kpis?.netRevenue)}
            subtitle={`Collected ${formatINR(kpis?.collectedRevenue)} · Refunds ${formatINR(kpis?.refunds)}`}
            icon={<IndianRupee className="w-5 h-5 text-[#F00018]" />}
          />
          <KpiCard
            title="Booked Revenue"
            value={isLoading ? '...' : formatINR(kpis?.bookedRevenue)}
            subtitle={`Outstanding Balance: ${formatINR(kpis?.outstandingBalance)}`}
            icon={<TrendingUp className="w-5 h-5 text-[#050A32]" />}
          />
          <KpiCard
            title="Current Occupancy"
            value={isLoading ? '...' : `${kpis?.occupancyPercent ?? 0}%`}
            subtitle={`${kpis?.occupiedRooms ?? 0} occupied · ${kpis?.availableRooms ?? 0} available of ${kpis?.totalRooms ?? 0}`}
            icon={<BedDouble className="w-5 h-5 text-blue-600" />}
          />
          <KpiCard
            title="Arrivals & Departures"
            value={isLoading ? '...' : `${kpis?.todayArrivals ?? 0} / ${kpis?.todayDepartures ?? 0}`}
            subtitle={`Total active bookings: ${kpis?.totalBookings ?? 0}`}
            icon={<CalendarCheck className="w-5 h-5 text-emerald-600" />}
          />
        </div>

        {/* Secondary Operations KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <MiniStat
            label="Today's Collections"
            value={formatINR(kpis?.todayRevenue)}
            sub={`Monthly: ${formatINR(kpis?.monthlyRevenue)}`}
            icon={<Clock className="w-4 h-4 text-slate-500" />}
          />
          <MiniStat
            label="Restaurant / Bistro POS"
            value={formatINR(kpis?.restaurantSales)}
            sub={`${kpis?.kitchenOrdersPending ?? 0} pending KOTs`}
            icon={<Utensils className="w-4 h-4 text-amber-600" />}
          />
          <MiniStat
            label="Adventure Park Sales"
            value={formatINR(kpis?.activitySales)}
            sub="Activity counter & passes"
            icon={<Compass className="w-4 h-4 text-[#F00018]" />}
          />
          <MiniStat
            label="Staff Attendance Today"
            value={`${kpis?.employeeAttendancePresent ?? 0} / ${kpis?.employeeTotal ?? 0}`}
            sub={`${kpis?.inventoryAlerts ?? 0} low stock alerts`}
            icon={<Users className="w-4 h-4 text-emerald-600" />}
          />
        </div>

        {/* Analytics Charts Row */}
        <div className="grid lg:grid-cols-3 gap-6">
          {/* Revenue Trend */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Property-Wise Revenue Split</h2>
                <p className="text-xs text-slate-500">Booked vs Collected Revenue by Property</p>
              </div>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data?.charts?.propertyRevenue || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="property" tick={{ fontSize: 12 }} />
                  <YAxis tick={{ fontSize: 12 }} />
                  <Tooltip formatter={(val: any) => formatINR(val)} />
                  <Bar dataKey="booked" name="Booked" fill="#050A32" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="collected" name="Collected" fill="#F00018" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Payment Methods Pie */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-1">Payment Methods</h2>
            <p className="text-xs text-slate-500 mb-4">Verified payment distribution</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data?.charts?.paymentMethods || []}
                    dataKey="total"
                    nameKey="method"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={4}
                  >
                    {(data?.charts?.paymentMethods || []).map((_: any, i: number) => (
                      <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: any) => formatINR(val)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* Daily Collection Trend + Active Stays Table */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-1">Daily Collections (14 Days)</h2>
            <p className="text-xs text-slate-500 mb-4">Actual settled payment inflows</p>
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={data?.charts?.revenueByDay || []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: any) => formatINR(val)} />
                  <Area
                    type="monotone"
                    dataKey="collected"
                    stroke="#050A32"
                    fill="#050A32"
                    fillOpacity={0.12}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Active Guests & Upcoming Arrivals</h2>
                <p className="text-xs text-slate-500">Live Front Desk queue</p>
              </div>
              <Link href="/front-desk" className="text-xs font-semibold text-[#F00018] hover:underline">
                Open Front Desk →
              </Link>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                    <th className="pb-2">Guest</th>
                    <th className="pb-2">Room</th>
                    <th className="pb-2">Dates</th>
                    <th className="pb-2">Status</th>
                    <th className="pb-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.operationalOverview?.activeAndUpcomingStays || []).map((st: any) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="py-2.5">
                        <p className="font-medium text-slate-900">{st.guest_name}</p>
                        <p className="text-[11px] font-mono text-slate-500">{st.booking_reference}</p>
                      </td>
                      <td className="py-2.5 font-mono text-xs">{st.room_number || 'Unassigned'}</td>
                      <td className="py-2.5 text-xs text-slate-600">
                        {formatDate(st.check_in_date)} → {formatDate(st.check_out_date)}
                      </td>
                      <td className="py-2.5">
                        <span
                          className={`text-xs font-medium px-2 py-0.5 rounded-full ${
                            st.status === 'checked_in'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          {st.status}
                        </span>
                      </td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-xs font-semibold">
                        {formatINR(st.balance_due)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</span>
        <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">{icon}</div>
      </div>
      <div className="mt-3">
        <div className="text-2xl font-bold text-slate-900 tabular-nums">{value}</div>
        <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
      </div>
    </div>
  );
}

function MiniStat({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4">
      <div className="flex items-center justify-between text-xs text-slate-500 font-medium">
        <span>{label}</span>
        {icon}
      </div>
      <div className="text-lg font-bold text-slate-900 tabular-nums mt-1">{value}</div>
      <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>
    </div>
  );
}
