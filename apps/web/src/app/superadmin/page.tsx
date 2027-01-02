'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import {
  ShieldAlert,
  Building2,
  Globe2,
  Lock,
  Unlock,
  Plus,
  Users,
  Sliders,
  Eye,
  EyeOff,
  LogOut,
  CheckCircle2,
  X,
  ArrowRight,
  IndianRupee,
  TrendingUp,
  Receipt,
  Printer,
  RefreshCw,
} from 'lucide-react';

export default function SuperAdminPortalPage() {
  const { user, loading, login, logout, refreshMe } = useAuth();
  const qc = useQueryClient();

  // Super Admin dedicated login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Control Center state
  const [tab, setTab] = useState<'ventures' | 'analytics' | 'billing' | 'access' | 'features'>('ventures');
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [newVentureOpen, setNewVentureOpen] = useState(false);
  const [addPropOrg, setAddPropOrg] = useState<any>(null);
  const [editOrg, setEditOrg] = useState<any>(null);
  const [guestsOrg, setGuestsOrg] = useState<any>(null);
  const [invoiceModalOpen, setInvoiceModalOpen] = useState(false);
  const [viewInvoice, setViewInvoice] = useState<any>(null);
  const [invoiceForm, setInvoiceForm] = useState({
    organizationId: '',
    planName: 'enterprise',
    billingCycle: 'monthly' as 'monthly' | 'quarterly' | 'annual' | 'one_time',
    subtotal: 14999,
    gstPercent: 18,
    autoRenew: true,
    notes: '',
  });

  const [ventureForm, setVentureForm] = useState({
    name: '',
    gstin: '',
    logoUrl: '/brands/red-rush/red-rush-original.png',
    customDomain: '',
    stagingDomain: '',
    propertyName: '',
    propertyCode: '',
    city: '',
    state: 'Telangana',
    adminName: '',
    adminEmail: '',
    adminPassword: '',
  });

  const [newPropForm, setNewPropForm] = useState({
    name: '',
    code: '',
    propertyType: 'resort',
    city: '',
    state: 'Telangana',
    status: 'active' as 'active' | 'disabled',
  });

  const isSuper = Boolean(user?.isSuperAdmin);

  const { data: saasData } = useQuery({
    queryKey: ['super-master-overview'],
    queryFn: () => apiFetch('/super-master/overview'),
    enabled: isSuper,
  });

  const { data: orgGuestsData } = useQuery({
    queryKey: ['super-master-guests', guestsOrg?.id],
    queryFn: () => apiFetch(`/super-master/organizations/${guestsOrg.id}/guests`),
    enabled: isSuper && Boolean(guestsOrg?.id),
  });

  const { data: saasBillingData } = useQuery({
    queryKey: ['super-master-invoices'],
    queryFn: () => apiFetch('/super-master/invoices'),
    enabled: isSuper,
  });

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: ['super-master-overview'] });
    await qc.refetchQueries({ queryKey: ['super-master-overview'] });
    qc.invalidateQueries({ queryKey: ['super-master-invoices'] });
    qc.invalidateQueries({ queryKey: ['super-master-config'] });
    refreshMe();
  };

  const createInvoiceMut = useMutation({
    mutationFn: () =>
      apiFetch('/super-master/invoices', {
        method: 'POST',
        body: {
          ...invoiceForm,
          organizationId: invoiceForm.organizationId || saasData?.organizations?.[0]?.id,
          subtotal: Number(invoiceForm.subtotal),
          gstPercent: Number(invoiceForm.gstPercent),
        },
      }),
    onSuccess: (res: any) => {
      refreshAll();
      setInvoiceModalOpen(false);
      setErrorMsg('');
      setBanner(`Generated invoice ${res.invoice.invoice_number} for ${formatINR(res.invoice.total_amount)}.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to generate invoice'),
  });

  const generateRecurringMut = useMutation({
    mutationFn: () => apiFetch('/super-master/invoices/generate-recurring', { method: 'POST' }),
    onSuccess: (res: any) => {
      refreshAll();
      setErrorMsg('');
      setBanner(
        res.generatedCount > 0
          ? `Generated ${res.generatedCount} monthly recurring invoice(s).`
          : 'All active ventures already have a recurring invoice for this month.',
      );
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to generate recurring batch'),
  });

  const updateInvoiceStatusMut = useMutation({
    mutationFn: ({ id, status, lockTenantOnOverdue }: { id: string; status: 'issued' | 'paid' | 'overdue' | 'void'; lockTenantOnOverdue?: boolean }) =>
      apiFetch(`/super-master/invoices/${id}/status`, {
        method: 'PATCH',
        body: { status, paymentMethod: status === 'paid' ? 'bank_transfer' : undefined, lockTenantOnOverdue },
      }),
    onSuccess: (res: any) => {
      refreshAll();
      setErrorMsg('');
      setBanner(`Invoice ${res.invoice.invoice_number} marked ${res.invoice.status.toUpperCase()}.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to update invoice status'),
  });

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setGuestsOrg(null);
        setEditOrg(null);
        setAddPropOrg(null);
        setNewVentureOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, []);

  const togglePropMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'disabled' }) =>
      apiFetch(`/super-master/properties/${id}/status`, { method: 'PATCH', body: { status } }),
    onSuccess: (res: any) => {
      qc.setQueryData(['super-master-overview'], (prev: any) => {
        if (!prev?.organizations) return prev;
        return {
          ...prev,
          organizations: prev.organizations.map((org: any) => ({
            ...org,
            properties: (org.properties || []).map((p: any) =>
              p.id === res.property.id ? { ...p, status: res.property.status } : p
            ),
          })),
        };
      });
      refreshAll();
      setErrorMsg('');
      setBanner(`Property "${res.property.name}" is now ${res.property.status.toUpperCase()}.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to update property status'),
  });

  const createVentureMut = useMutation({
    mutationFn: () => apiFetch('/super-master/organizations', { method: 'POST', body: ventureForm }),
    onSuccess: (res: any) => {
      refreshAll();
      setNewVentureOpen(false);
      setErrorMsg('');
      setVentureForm({
        name: '', gstin: '', logoUrl: '/brands/red-rush/red-rush-original.png',
        customDomain: '', stagingDomain: '', propertyName: '', propertyCode: '',
        city: '', state: 'Telangana', adminName: '', adminEmail: '', adminPassword: '',
      });
      setBanner(`Provisioned new venture "${res.organization.name}" with property ${res.property.code} & admin ${res.admin.email}.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to provision venture'),
  });

  const updateVentureMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      apiFetch(`/super-master/organizations/${id}`, { method: 'PATCH', body: payload }),
    onSuccess: (res: any) => {
      refreshAll();
      setEditOrg(null);
      setErrorMsg('');
      setBanner(
        `Updated "${res.organization.name}" (${res.organization.environment_mode.toUpperCase()} · Billing: ${res.organization.billing_status.toUpperCase()})${
          res.disabledTestCount ? ` · Auto-disabled ${res.disabledTestCount} test account(s)` : ''
        }.`,
      );
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to update venture'),
  });

  const addPropMut = useMutation({
    mutationFn: () =>
      apiFetch('/super-master/properties', {
        method: 'POST',
        body: { ...newPropForm, organizationId: addPropOrg.id },
      }),
    onSuccess: (res: any) => {
      refreshAll();
      setAddPropOrg(null);
      setNewPropForm({ name: '', code: '', propertyType: 'resort', city: '', state: 'Telangana', status: 'active' });
      setBanner(`Added property "${res.property.name}" (${res.property.code}).`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to create property'),
  });

  const setUserPropsMut = useMutation({
    mutationFn: ({ userId, accessAllProperties, propertyIds }: { userId: string; accessAllProperties: boolean; propertyIds: string[] }) =>
      apiFetch(`/super-master/users/${userId}/properties`, {
        method: 'PATCH',
        body: { accessAllProperties, propertyIds },
      }),
    onSuccess: () => {
      refreshAll();
      setBanner('Admin property access mapping updated in real time.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to update property access'),
  });

  const [selectedFeatureOrgId, setSelectedFeatureOrgId] = useState<string>('');

  const toggleFeatureMut = useMutation({
    mutationFn: (payload: { featureFlags: Record<string, boolean>; organizationId?: string }) =>
      apiFetch('/super-master/features', { method: 'PATCH', body: payload }),
    onSuccess: () => {
      refreshAll();
      setBanner('Client module & feature switches updated in real time.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to update feature switches'),
  });

  const handleSuperLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      await login(email.trim(), password, 'superadmin');
    } catch (err: any) {
      setAuthError(err.message || 'Super Admin authentication failed');
    } finally {
      setAuthLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#050A32] text-white flex items-center justify-center text-sm">
        Verifying Super Admin session...
      </div>
    );
  }

  // Dedicated Private Super Admin Login Screen
  if (!user || !user.isSuperAdmin) {
    return (
      <div className="min-h-screen bg-[#050A32] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl p-7 space-y-6">
          <div className="space-y-2 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#050A32] text-cyan-300 mx-auto flex items-center justify-center">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <h1 className="text-xl font-bold text-slate-900">Rentcot Super Admin Portal</h1>
            <p className="text-xs text-slate-500">
              Restricted Platform Control Plane. Tenant Admin &amp; Staff logins are not permitted here.
            </p>
          </div>

          {user && !user.isSuperAdmin && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
              <span>Currently signed in as tenant user ({user.email}).</span>
              <button onClick={logout} className="font-bold underline shrink-0">Sign out</button>
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-semibold">
              {authError}
            </div>
          )}

          <form onSubmit={handleSuperLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Super Admin Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@rentcot.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">Password</label>
              <div className="relative">
                <input
                  type={showPwd ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter Super Admin password"
                  className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <button
              type="submit"
              disabled={authLoading}
              className="w-full py-3 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              {authLoading ? 'Authenticating...' : 'Enter Super Admin Control Plane'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>
    );
  }

  const summary = saasData?.summary;
  const organizations = saasData?.organizations || [];

  return (
    <div className="min-h-screen bg-[#F5F6FA] text-slate-900">
      {/* Top Bar */}
      <header className="bg-[#050A32] text-white px-6 py-4 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30 shadow-md">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#F00018] flex items-center justify-center">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <div className="font-bold text-base leading-tight">Rentcot Platform Super Admin</div>
            <div className="text-[11px] text-cyan-300">
              Multi-Venture White-Label SaaS Control Plane · {user.email}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 bg-white/10 p-1 rounded-xl">
            {[
              { id: 'ventures', label: 'Ventures & Properties', icon: Building2 },
              { id: 'analytics', label: 'Revenue Analytics', icon: TrendingUp },
              { id: 'billing', label: 'SaaS Billing & Invoices', icon: Receipt },
              { id: 'access', label: 'Admin Property Access', icon: Users },
              { id: 'features', label: 'Module Switches', icon: Sliders },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                    tab === t.id ? 'bg-white text-[#050A32]' : 'text-slate-200 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
          <button
            onClick={() => setNewVentureOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> Provision New Venture
          </button>
          <button
            onClick={logout}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-6 space-y-6">
        {/* Platform-Wide Analytics KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Client Ventures</div>
            <div className="text-2xl font-bold font-mono text-[#050A32] mt-1">{summary?.totalVentures ?? 0}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Live Properties</div>
            <div className="text-2xl font-bold font-mono text-emerald-700 mt-1">
              {summary?.activeProperties ?? 0} <span className="text-sm text-slate-400">/ {summary?.totalProperties ?? 0}</span>
            </div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Platform Sales</div>
            <div className="text-xl font-bold font-mono text-[#050A32] mt-1">{formatINR(summary?.totalSales ?? 0)}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Total Bookings</div>
            <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{summary?.totalBookings ?? 0}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 col-span-2 lg:col-span-1">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Total Guests</div>
            <div className="text-2xl font-bold font-mono text-[#F00018] mt-1">{summary?.totalGuests ?? 0}</div>
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center justify-between">
            <span className="flex items-center gap-2"><CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}</span>
            <button onClick={() => setBanner('')}><X className="w-4 h-4" /></button>
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">{errorMsg}</div>
        )}

        {/* TAB 1: VENTURES, WHITE-LABEL DOMAINS, BILLING LOCK & PROPERTIES */}
        {tab === 'ventures' && (
          <div className="space-y-5">
            {organizations.map((org: any) => {
              const isLocked = ['suspended', 'payment_due'].includes(org.billing_status);
              return (
                <div key={org.id} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-2xs">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                    <div className="flex items-center gap-3.5">
                      {org.logo_url && (
                        <img src={org.logo_url} alt={org.name} className="h-12 w-12 object-contain rounded-xl bg-[#050A32] p-1.5" />
                      )}
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-lg font-bold text-slate-900">{org.name}</h2>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${org.environment_mode === 'live' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'}`}>
                            {org.environment_mode || 'staging'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${isLocked ? 'bg-red-100 text-[#F00018]' : 'bg-emerald-50 text-emerald-700'}`}>
                            Billing: {(org.billing_status || 'active').replace('_', ' ')}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-3">
                          <span><Globe2 className="w-3 h-3 inline mr-1" />Live URL: <strong className="font-mono">{org.custom_domain || 'Not set'}</strong></span>
                          <span>Staging URL: <strong className="font-mono">{org.staging_domain || 'Not set'}</strong></span>
                          <span>Sales: <strong className="font-mono text-[#050A32]">{formatINR(org.total_sales)}</strong> · {org.total_bookings} bookings · {org.total_guests} guests</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => setGuestsOrg(org)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50"
                      >
                        View Guests ({org.total_guests})
                      </button>
                      <button
                        onClick={() =>
                          setEditOrg({
                            id: org.id,
                            name: org.name,
                            logoUrl: org.logo_url || '',
                            customDomain: org.custom_domain || '',
                            stagingDomain: org.staging_domain || '',
                            environmentMode: org.environment_mode || 'staging',
                            billingStatus: org.billing_status || 'active',
                            billingDueAmount: Number(org.billing_due_amount || 0),
                            billingLockMessage: org.billing_lock_message || '',
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-bold"
                      >
                        Branding, Domain &amp; Billing
                      </button>
                      <button
                        onClick={() => setAddPropOrg(org)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F00018] text-white text-xs font-bold"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Property
                      </button>
                    </div>
                  </div>

                  {/* Properties under this Venture */}
                  <div className="grid md:grid-cols-2 gap-3">
                    {(org.properties || []).map((p: any) => {
                      const active = p.status === 'active';
                      return (
                        <div key={p.id} className={`p-4 rounded-xl border flex items-center justify-between gap-3 ${active ? 'border-slate-200 bg-slate-50/50' : 'border-red-200 bg-red-50/30'}`}>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-slate-900">{p.name}</span>
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 font-bold">{p.code}</span>
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {p.city || 'India'} · {p.room_count} units · Sales: <strong className="font-mono">{formatINR(p.property_sales)}</strong> · Status:{' '}
                              <strong className={active ? 'text-emerald-700 uppercase' : 'text-[#F00018] uppercase'}>{p.status}</strong>
                            </div>
                          </div>
                          <button
                            onClick={() => togglePropMut.mutate({ id: p.id, status: active ? 'disabled' : 'active' })}
                            disabled={togglePropMut.isPending}
                            className={`inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold shrink-0 ${
                              active ? 'bg-red-50 text-[#F00018] border border-red-200 hover:bg-red-100' : 'bg-emerald-600 text-white hover:bg-emerald-700'
                            }`}
                          >
                            {active ? <><Lock className="w-3.5 h-3.5" /> Disable</> : <><Unlock className="w-3.5 h-3.5" /> Enable Live</>}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 2: PER-ADMIN PROPERTY ACCESS MAPPING */}
        {tab === 'access' && (
          <div className="space-y-5">
            {organizations.map((org: any) => (
              <div key={org.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div>
                  <h2 className="font-bold text-slate-900">{org.name} — Admin &amp; Staff Property Access Control</h2>
                  <p className="text-xs text-slate-500">
                    Control exactly which properties each Admin or Staff member can view and switch between.
                  </p>
                </div>
                <div className="divide-y divide-slate-100">
                  {(org.users || []).map((u: any) => {
                    const assigned = new Set<string>(u.assigned_property_ids || []);
                    return (
                      <div key={u.id} className="py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
                        <div>
                          <div className="font-bold text-slate-900">{u.full_name} <span className="font-normal text-slate-500">({u.email})</span></div>
                          <div className="text-slate-500">Roles: {(u.roles || []).join(', ')} · Status: <strong className="uppercase">{u.status}</strong></div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-100 font-semibold cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(u.access_all_properties)}
                              onChange={(e) =>
                                setUserPropsMut.mutate({
                                  userId: u.id,
                                  accessAllProperties: e.target.checked,
                                  propertyIds: e.target.checked ? [] : (org.properties || []).filter((p: any) => p.status === 'active').slice(0, 1).map((p: any) => p.id),
                                })
                              }
                              className="accent-[#F00018]"
                            />
                            All Active Properties
                          </label>
                          {!u.access_all_properties &&
                            (org.properties || []).map((p: any) => {
                              const hasProp = assigned.has(p.id);
                              return (
                                <label key={p.id} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={hasProp}
                                    onChange={(e) => {
                                      const next = new Set(assigned);
                                      if (e.target.checked) next.add(p.id);
                                      else next.delete(p.id);
                                      setUserPropsMut.mutate({
                                        userId: u.id,
                                        accessAllProperties: false,
                                        propertyIds: Array.from(next),
                                      });
                                    }}
                                    className="accent-[#050A32]"
                                  />
                                  {p.name} ({p.code})
                                </label>
                              );
                            })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* TAB 3: PER-VENTURE / CLIENT FEATURE SWITCHES */}
        {tab === 'features' && (() => {
          const orgList = saasData?.organizations || [];
          const activeFeatureOrg =
            orgList.find((o: any) => o.id === selectedFeatureOrgId) || orgList[0] || null;
          const activeFlags = activeFeatureOrg?.featureFlags || saasData?.featureFlags || {};
          return (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-bold text-slate-900">Per-Venture Module &amp; Feature Access Control</h2>
                  <p className="text-xs text-slate-500">
                    Enable or disable modules (including upcoming Ticketing &amp; QR Entry) per client venture in real time.
                  </p>
                </div>
                {orgList.length > 0 && (
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-500 uppercase">Target Venture:</span>
                    <select
                      aria-label="Target Venture for Feature Flags"
                      value={activeFeatureOrg?.id || ''}
                      onChange={(e) => setSelectedFeatureOrgId(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 text-xs font-bold text-slate-900"
                    >
                      {orgList.map((o: any) => (
                        <option key={o.id} value={o.id}>
                          {o.name} ({o.environment_mode?.toUpperCase() || 'STAGING'})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {Object.entries(activeFlags).map(([key, enabled]) => (
                  <label key={key} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-50">
                    <div>
                      <div className="text-xs font-bold uppercase text-slate-800">{key.replace(/_/g, ' ')}</div>
                      {(key === 'ticketing' || key === 'qr_entry') && (
                        <div className="text-[10px] text-[#F00018] font-semibold">Add-on Module</div>
                      )}
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(enabled)}
                      onChange={(e) =>
                        toggleFeatureMut.mutate({
                          organizationId: activeFeatureOrg?.id,
                          featureFlags: { [key]: e.target.checked },
                        })
                      }
                      className="w-4 h-4 accent-[#F00018]"
                    />
                  </label>
                ))}
              </div>
            </div>
          );
        })()}

        {/* TAB 4: CROSS-TENANT REVENUE & PERFORMANCE ANALYTICS */}
        {tab === 'analytics' && (() => {
          const ranked = saasBillingData?.revenueByVenture || [];
          const maxRev = Math.max(1, ...ranked.map((r: any) => Number(r.resort_revenue || 0)));
          const topAccount = ranked[0] || null;
          const zeroOrLowest = ranked.length > 0 ? ranked[ranked.length - 1] : null;
          return (
            <div className="space-y-5">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-emerald-200 p-5">
                  <div className="text-[11px] font-bold uppercase text-emerald-700">Highest Revenue Venture</div>
                  <div className="text-lg font-black text-slate-900 mt-1">{topAccount?.name || '—'}</div>
                  <div className="text-2xl font-mono font-black text-emerald-700 mt-1">
                    {formatINR(topAccount?.resort_revenue || 0)}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {topAccount ? `${topAccount.total_bookings} bookings · ${topAccount.total_guests} guests · ${topAccount.active_properties}/${topAccount.total_properties} live properties` : 'No data yet'}
                  </div>
                </div>
                <div className="bg-white rounded-2xl border border-amber-200 p-5">
                  <div className="text-[11px] font-bold uppercase text-amber-700">Lowest / Zero-Revenue Venture</div>
                  <div className="text-lg font-black text-slate-900 mt-1">{zeroOrLowest?.name || '—'}</div>
                  <div className="text-2xl font-mono font-black text-amber-700 mt-1">
                    {formatINR(zeroOrLowest?.resort_revenue || 0)}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {zeroOrLowest ? `${zeroOrLowest.total_bookings} bookings · ${zeroOrLowest.total_guests} guests · Billing: ${(zeroOrLowest.billing_status || 'active').toUpperCase()}` : 'No data yet'}
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <div>
                  <h2 className="font-bold text-slate-900">Cross-Tenant Revenue &amp; Booking Comparison</h2>
                  <p className="text-xs text-slate-500">Ranked by total paid resort revenue across every client venture.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                      <tr>
                        <th className="p-2.5">Rank</th>
                        <th className="p-2.5">Client Venture</th>
                        <th className="p-2.5">Properties</th>
                        <th className="p-2.5 text-right">Bookings</th>
                        <th className="p-2.5 text-right">MTD Revenue</th>
                        <th className="p-2.5 text-right">Total Revenue</th>
                        <th className="p-2.5 w-40">Share</th>
                        <th className="p-2.5 text-right">SaaS Paid / Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {ranked.map((r: any, idx: number) => {
                        const rev = Number(r.resort_revenue || 0);
                        const pct = Math.round((rev / maxRev) * 100);
                        return (
                          <tr key={r.id}>
                            <td className="p-2.5 font-mono font-bold text-slate-500">#{idx + 1}</td>
                            <td className="p-2.5">
                              <div className="font-bold text-slate-900">{r.name}</div>
                              <div className="text-[10px] text-slate-500 uppercase">{r.plan_name || 'enterprise'} · {r.environment_mode || 'staging'}</div>
                            </td>
                            <td className="p-2.5 font-mono">{r.active_properties} / {r.total_properties}</td>
                            <td className="p-2.5 text-right font-mono">{r.total_bookings}</td>
                            <td className="p-2.5 text-right font-mono text-slate-700">{formatINR(r.mtd_resort_revenue)}</td>
                            <td className="p-2.5 text-right font-mono font-bold text-[#050A32]">{formatINR(rev)}</td>
                            <td className="p-2.5">
                              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div className="h-full bg-[#F00018]" style={{ width: `${pct}%` }} />
                              </div>
                            </td>
                            <td className="p-2.5 text-right font-mono">
                              <span className="text-emerald-700 font-bold">{formatINR(r.saas_paid)}</span>
                              {Number(r.saas_due || 0) > 0 && (
                                <span className="text-[#F00018] ml-1">/ {formatINR(r.saas_due)}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}

        {/* TAB 5: SAAS BILLING, RECURRING INVOICES & PLATFORM ACCOUNTING */}
        {tab === 'billing' && (() => {
          const acct = saasBillingData?.accounting || {};
          const invoices = saasBillingData?.invoices || [];
          return (
            <div className="space-y-5">
              <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Monthly Recurring (MRR)</div>
                  <div className="text-xl font-mono font-black text-[#050A32] mt-1">{formatINR(acct.mrr || 0)}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Annual Run Rate (ARR)</div>
                  <div className="text-xl font-mono font-black text-[#050A32] mt-1">{formatINR(acct.arr || 0)}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Total Collected</div>
                  <div className="text-xl font-mono font-black text-emerald-700 mt-1">{formatINR(acct.totalCollected || 0)}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Net Income (Ex-GST)</div>
                  <div className="text-xl font-mono font-black text-slate-900 mt-1">{formatINR(acct.netPlatformRevenue || 0)}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-500">GST Collected (18%)</div>
                  <div className="text-xl font-mono font-black text-slate-700 mt-1">{formatINR(acct.totalGstCollected || 0)}</div>
                </div>
                <div className="bg-white rounded-xl border border-slate-200 p-4">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Pending Receivables</div>
                  <div className="text-xl font-mono font-black text-[#F00018] mt-1">{formatINR(acct.totalOutstanding || 0)}</div>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-slate-900">Platform SaaS Invoices &amp; Recurring Billing</h2>
                    <p className="text-xs text-slate-500">Generate one-time or recurring monthly/annual invoices, track GST, and auto-lock overdue tenants.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => generateRecurringMut.mutate()}
                      disabled={generateRecurringMut.isPending}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-800"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Generate Monthly Recurring Batch
                    </button>
                    <button
                      onClick={() => {
                        setInvoiceForm((f) => ({ ...f, organizationId: organizations[0]?.id || '' }));
                        setInvoiceModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
                    >
                      <Plus className="w-3.5 h-3.5" /> Create Invoice
                    </button>
                  </div>
                </div>

                {invoices.length === 0 ? (
                  <div className="text-xs text-slate-400 py-8 text-center">No platform invoices generated yet. Click &ldquo;Create Invoice&rdquo; or &ldquo;Generate Monthly Recurring Batch&rdquo;.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                        <tr>
                          <th className="p-2.5">Invoice #</th>
                          <th className="p-2.5">Client Venture</th>
                          <th className="p-2.5">Cycle</th>
                          <th className="p-2.5">Due Date</th>
                          <th className="p-2.5 text-right">Subtotal</th>
                          <th className="p-2.5 text-right">GST</th>
                          <th className="p-2.5 text-right">Total</th>
                          <th className="p-2.5">Status</th>
                          <th className="p-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {invoices.map((inv: any) => (
                          <tr key={inv.id}>
                            <td className="p-2.5 font-mono font-bold text-slate-900">{inv.invoice_number}</td>
                            <td className="p-2.5 font-semibold text-slate-800">{inv.organization_name}</td>
                            <td className="p-2.5 uppercase">{inv.billing_cycle}{inv.auto_renew ? ' (Auto)' : ''}</td>
                            <td className="p-2.5 font-mono text-slate-500">{String(inv.due_date).slice(0, 10)}</td>
                            <td className="p-2.5 text-right font-mono">{formatINR(inv.subtotal)}</td>
                            <td className="p-2.5 text-right font-mono text-slate-500">{formatINR(inv.gst_amount)}</td>
                            <td className="p-2.5 text-right font-mono font-bold text-[#050A32]">{formatINR(inv.total_amount)}</td>
                            <td className="p-2.5">
                              <span className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                                inv.status === 'paid' ? 'bg-emerald-100 text-emerald-800'
                                : inv.status === 'overdue' ? 'bg-red-100 text-[#F00018]'
                                : inv.status === 'void' ? 'bg-slate-200 text-slate-500'
                                : 'bg-amber-100 text-amber-800'
                              }`}>
                                {inv.status}
                              </span>
                            </td>
                            <td className="p-2.5 text-right space-x-1 whitespace-nowrap">
                              <button
                                onClick={() => setViewInvoice(inv)}
                                className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 font-semibold"
                              >
                                View
                              </button>
                              {inv.status !== 'paid' && inv.status !== 'void' && (
                                <>
                                  <button
                                    onClick={() => updateInvoiceStatusMut.mutate({ id: inv.id, status: 'paid' })}
                                    className="px-2 py-1 rounded bg-emerald-700 text-white font-bold"
                                  >
                                    Mark Paid
                                  </button>
                                  <button
                                    onClick={() => updateInvoiceStatusMut.mutate({ id: inv.id, status: 'overdue', lockTenantOnOverdue: true })}
                                    className="px-2 py-1 rounded bg-[#F00018] text-white font-bold"
                                  >
                                    Overdue &amp; Lock
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          );
        })()}
      </main>

      {/* Modal: Create SaaS Invoice */}
      {invoiceModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Generate SaaS Subscription Invoice</h3>
              <button aria-label="Close modal" onClick={() => setInvoiceModalOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createInvoiceMut.mutate(); }} className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-slate-600">Client Venture</label>
                <select
                  value={invoiceForm.organizationId || organizations[0]?.id || ''}
                  onChange={(e) => setInvoiceForm({ ...invoiceForm, organizationId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border font-semibold mt-1"
                >
                  {organizations.map((o: any) => (
                    <option key={o.id} value={o.id}>{o.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-600">Billing Cycle</label>
                  <select
                    value={invoiceForm.billingCycle}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, billingCycle: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-lg border font-semibold mt-1"
                  >
                    <option value="monthly">Monthly (Recurring)</option>
                    <option value="quarterly">Quarterly (Recurring)</option>
                    <option value="annual">Annual (Recurring)</option>
                    <option value="one_time">One-Time Setup / Add-on</option>
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-slate-600">Plan Tier</label>
                  <select
                    value={invoiceForm.planName}
                    onChange={(e) => setInvoiceForm({ ...invoiceForm, planName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border font-semibold mt-1"
                  >
                    <option value="starter">Starter</option>
                    <option value="pro">Pro</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="font-semibold text-slate-600">Subtotal (INR)</label>
                  <input type="number" min="1" required value={invoiceForm.subtotal} onChange={(e) => setInvoiceForm({ ...invoiceForm, subtotal: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-mono mt-1" />
                </div>
                <div>
                  <label className="font-semibold text-slate-600">GST %</label>
                  <input type="number" min="0" max="28" value={invoiceForm.gstPercent} onChange={(e) => setInvoiceForm({ ...invoiceForm, gstPercent: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-mono mt-1" />
                </div>
              </div>
              <label className="flex items-center gap-2 font-semibold text-slate-700">
                <input type="checkbox" checked={invoiceForm.autoRenew} onChange={(e) => setInvoiceForm({ ...invoiceForm, autoRenew: e.target.checked })} className="accent-[#F00018]" />
                Auto-renew recurring billing cycle
              </label>
              <input placeholder="Notes (optional)" value={invoiceForm.notes} onChange={(e) => setInvoiceForm({ ...invoiceForm, notes: e.target.value })} className="w-full px-3 py-2 rounded-lg border" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInvoiceModalOpen(false)} className="px-4 py-2 rounded-lg border">Cancel</button>
                <button type="submit" disabled={createInvoiceMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white font-bold">
                  Generate Invoice
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Printable Invoice Receipt */}
      {viewInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-start border-b pb-3">
              <div>
                <div className="text-xs font-bold uppercase text-[#F00018]">Rentcot Platform Tax Invoice</div>
                <div className="text-lg font-mono font-black text-slate-900">{viewInvoice.invoice_number}</div>
              </div>
              <button aria-label="Close modal" onClick={() => setViewInvoice(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-slate-500">Billed To</div>
                <div className="font-bold text-slate-900">{viewInvoice.organization_name}</div>
                <div className="text-slate-500">Plan: {(viewInvoice.plan_name || 'enterprise').toUpperCase()}</div>
              </div>
              <div className="text-right">
                <div className="text-slate-500">Cycle: <strong className="uppercase">{viewInvoice.billing_cycle}</strong></div>
                <div className="text-slate-500">Due: <strong className="font-mono">{String(viewInvoice.due_date).slice(0, 10)}</strong></div>
                <div className="text-slate-500">Status: <strong className="uppercase">{viewInvoice.status}</strong></div>
              </div>
            </div>
            <div className="border rounded-xl overflow-hidden text-xs">
              <div className="bg-slate-50 p-2.5 font-bold text-slate-600 flex justify-between">
                <span>Description</span><span>Amount</span>
              </div>
              {(viewInvoice.line_items || []).map((li: any, i: number) => (
                <div key={i} className="p-2.5 border-t flex justify-between">
                  <span>{li.description} × {li.qty}</span>
                  <span className="font-mono">{formatINR(Number(li.qty) * Number(li.rate))}</span>
                </div>
              ))}
              <div className="p-2.5 border-t bg-slate-50 space-y-1">
                <div className="flex justify-between"><span>Subtotal</span><span className="font-mono">{formatINR(viewInvoice.subtotal)}</span></div>
                <div className="flex justify-between"><span>GST ({viewInvoice.gst_percent}%)</span><span className="font-mono">{formatINR(viewInvoice.gst_amount)}</span></div>
                <div className="flex justify-between font-black text-sm text-[#050A32] pt-1 border-t"><span>Total</span><span className="font-mono">{formatINR(viewInvoice.total_amount)}</span></div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border font-bold text-xs">
                <Printer className="w-3.5 h-3.5" /> Print / PDF
              </button>
              <button onClick={() => setViewInvoice(null)} className="px-4 py-2 rounded-lg bg-[#050A32] text-white font-bold text-xs">Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Provision New Client Venture */}
      {newVentureOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Provision New Client Venture / Resort</h3>
              <button onClick={() => setNewVentureOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createVentureMut.mutate(); }} className="space-y-3 text-xs">
              <input required placeholder="Venture / Agency Name *" value={ventureForm.name} onChange={(e) => setVentureForm({ ...ventureForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Logo URL" value={ventureForm.logoUrl} onChange={(e) => setVentureForm({ ...ventureForm, logoUrl: e.target.value })} className="px-3 py-2 rounded-lg border" />
                <input placeholder="GSTIN (optional)" value={ventureForm.gstin} onChange={(e) => setVentureForm({ ...ventureForm, gstin: e.target.value })} className="px-3 py-2 rounded-lg border font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Custom Live Domain (e.g. app.resort.com)" value={ventureForm.customDomain} onChange={(e) => setVentureForm({ ...ventureForm, customDomain: e.target.value })} className="px-3 py-2 rounded-lg border font-mono" />
                <input placeholder="Staging / Dummy URL" value={ventureForm.stagingDomain} onChange={(e) => setVentureForm({ ...ventureForm, stagingDomain: e.target.value })} className="px-3 py-2 rounded-lg border font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="First Property Name *" value={ventureForm.propertyName} onChange={(e) => setVentureForm({ ...ventureForm, propertyName: e.target.value })} className="px-3 py-2 rounded-lg border text-sm" />
                <input required placeholder="Property Code (e.g. LVR) *" value={ventureForm.propertyCode} onChange={(e) => setVentureForm({ ...ventureForm, propertyCode: e.target.value })} className="px-3 py-2 rounded-lg border font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Tenant Admin Full Name *" value={ventureForm.adminName} onChange={(e) => setVentureForm({ ...ventureForm, adminName: e.target.value })} className="px-3 py-2 rounded-lg border" />
                <input type="email" required placeholder="Tenant Admin Email *" value={ventureForm.adminEmail} onChange={(e) => setVentureForm({ ...ventureForm, adminEmail: e.target.value })} className="px-3 py-2 rounded-lg border" />
              </div>
              <input type="password" required minLength={8} placeholder="Tenant Admin Password (min 8 chars) *" value={ventureForm.adminPassword} onChange={(e) => setVentureForm({ ...ventureForm, adminPassword: e.target.value })} className="w-full px-3 py-2 rounded-lg border" />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setNewVentureOpen(false)} className="px-4 py-2 rounded-lg border">Cancel</button>
                <button type="submit" disabled={createVentureMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white font-bold">
                  {createVentureMut.isPending ? 'Provisioning...' : 'Provision Venture'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Branding, Domain, Go-Live & Subscription Billing Lock */}
      {editOrg && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Manage Venture — {editOrg.name}</h3>
              <button onClick={() => setEditOrg(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateVentureMut.mutate({ id: editOrg.id, payload: editOrg });
              }}
              className="space-y-3 text-xs"
            >
              <input required value={editOrg.name} onChange={(e) => setEditOrg({ ...editOrg, name: e.target.value })} placeholder="Venture Name" className="w-full px-3 py-2 rounded-lg border text-sm font-semibold" />
              <input value={editOrg.logoUrl} onChange={(e) => setEditOrg({ ...editOrg, logoUrl: e.target.value })} placeholder="White-Label Logo URL" className="w-full px-3 py-2 rounded-lg border" />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-500 font-semibold">Custom Live Domain</label>
                  <input value={editOrg.customDomain} onChange={(e) => setEditOrg({ ...editOrg, customDomain: e.target.value })} placeholder="app.redrush.com" className="w-full px-3 py-2 rounded-lg border font-mono" />
                </div>
                <div>
                  <label className="text-slate-500 font-semibold">Staging / Demo URL</label>
                  <input value={editOrg.stagingDomain} onChange={(e) => setEditOrg({ ...editOrg, stagingDomain: e.target.value })} placeholder="redrush.staging.rentcot.com" className="w-full px-3 py-2 rounded-lg border font-mono" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-slate-500 font-semibold">Environment Mode</label>
                  <select value={editOrg.environmentMode} onChange={(e) => setEditOrg({ ...editOrg, environmentMode: e.target.value })} className="w-full px-3 py-2 rounded-lg border font-semibold">
                    <option value="staging">Staging (Test Accounts Allowed)</option>
                    <option value="live">Live (Auto-Disable Test Accounts)</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-500 font-semibold">Subscription Billing Status</label>
                  <select value={editOrg.billingStatus} onChange={(e) => setEditOrg({ ...editOrg, billingStatus: e.target.value })} className="w-full px-3 py-2 rounded-lg border font-semibold">
                    <option value="active">Active (Full Access)</option>
                    <option value="payment_due">Payment Due (Lock Access)</option>
                    <option value="suspended">Suspended (Lock Access)</option>
                  </select>
                </div>
              </div>
              {editOrg.billingStatus !== 'active' && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 space-y-2">
                  <div className="font-bold text-[#F00018] flex items-center gap-1"><IndianRupee className="w-3.5 h-3.5" /> Payment Lock Configuration</div>
                  <input type="number" min="0" value={editOrg.billingDueAmount} onChange={(e) => setEditOrg({ ...editOrg, billingDueAmount: Number(e.target.value) })} placeholder="Pending Due Amount (INR)" className="w-full px-3 py-1.5 rounded-lg border bg-white font-mono" />
                  <input value={editOrg.billingLockMessage} onChange={(e) => setEditOrg({ ...editOrg, billingLockMessage: e.target.value })} placeholder="Custom message shown to locked tenant users..." className="w-full px-3 py-1.5 rounded-lg border bg-white" />
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditOrg(null)} className="px-4 py-2 rounded-lg border">Cancel</button>
                <button type="submit" disabled={updateVentureMut.isPending} className="px-4 py-2 rounded-lg bg-[#050A32] text-white font-bold">
                  Save Venture Settings
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Property to Venture */}
      {addPropOrg && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Add Property under {addPropOrg.name}</h3>
              <button onClick={() => setAddPropOrg(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); addPropMut.mutate(); }} className="space-y-3 text-xs">
              <input required placeholder="Property Name *" value={newPropForm.name} onChange={(e) => setNewPropForm({ ...newPropForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <input required placeholder="Property Code (e.g. RRAP) *" value={newPropForm.code} onChange={(e) => setNewPropForm({ ...newPropForm, code: e.target.value })} className="w-full px-3 py-2 rounded-lg border font-mono" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="City" value={newPropForm.city} onChange={(e) => setNewPropForm({ ...newPropForm, city: e.target.value })} className="px-3 py-2 rounded-lg border" />
                <select value={newPropForm.status} onChange={(e) => setNewPropForm({ ...newPropForm, status: e.target.value as any })} className="px-3 py-2 rounded-lg border font-semibold">
                  <option value="active">Active (Live)</option>
                  <option value="disabled">Disabled (Hidden)</option>
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddPropOrg(null)} className="px-4 py-2 rounded-lg border">Cancel</button>
                <button type="submit" disabled={addPropMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white font-bold">Add Property</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Cross-Tenant Guest / Customer Data */}
      {guestsOrg && (
        <div
          role="dialog"
          aria-modal="true"
          tabIndex={-1}
          onClick={(e) => { if (e.target === e.currentTarget) setGuestsOrg(null); }}
          onKeyDown={(e) => { if (e.key === 'Escape') setGuestsOrg(null); }}
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-white rounded-2xl max-w-2xl w-full p-6 space-y-4 shadow-2xl my-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Customer Directory — {guestsOrg.name}</h3>
              <button aria-label="Close modal" onClick={() => setGuestsOrg(null)} className="p-1 rounded-lg hover:bg-slate-100"><X className="w-4 h-4 text-slate-500" /></button>
            </div>
            <div className="max-h-96 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                  <tr><th className="p-2">Guest</th><th className="p-2">Contact</th><th className="p-2 text-right">Stays</th><th className="p-2 text-right">Total Spent</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(orgGuestsData?.guests || []).map((g: any) => (
                    <tr key={g.id}>
                      <td className="p-2 font-semibold text-slate-900">{g.full_name}</td>
                      <td className="p-2 text-slate-500">{g.mobile} {g.email ? `· ${g.email}` : ''}</td>
                      <td className="p-2 text-right font-mono">{g.total_stays}</td>
                      <td className="p-2 text-right font-mono font-bold text-[#050A32]">{formatINR(g.total_spent)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
