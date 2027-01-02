'use client';

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, API_BASE } from '@/lib/api';
import {
  Settings,
  Shield,
  Plug,
  FileText,
  RefreshCw,
  Sliders,
  UserPlus,
  X,
  CreditCard,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Trash2,
  Lock,
  KeyRound,
  Pencil,
  Power,
} from 'lucide-react';

export default function SettingsPage() {
  const { user, refreshMe, hasPermission } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'razorpay' | 'super_master' | 'integrations' | 'users' | 'audit'>(
    user?.isSuperAdmin ? 'super_master' : 'razorpay',
  );
  const [banner, setBanner] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [roleModal, setRoleModal] = useState<{ mode: 'create' | 'edit'; id?: string; name: string; permissions: string[] } | null>(null);
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [editUser, setEditUser] = useState<any>(null);
  const [pwdUser, setPwdUser] = useState<any>(null);
  const [newPwdInput, setNewPwdInput] = useState('');
  const [generatedPwdBanner, setGeneratedPwdBanner] = useState<{ email: string; password: string } | null>(null);
  const [inviteForm, setInviteForm] = useState({
    fullName: '',
    email: '',
    password: '',
    phone: '',
    roleSlug: 'receptionist',
    accessAllProperties: false,
  });

  // Razorpay Admin configuration state
  const [rzpForm, setRzpForm] = useState({
    keyId: '',
    keySecret: '',
    webhookSecret: '',
    advancePercent: 100,
    isEnabled: true,
  });
  const [showKeySecret, setShowKeySecret] = useState(false);
  const [showWebhookSecret, setShowWebhookSecret] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const { data: intData } = useQuery({
    queryKey: ['settings-integrations'],
    queryFn: () => apiFetch('/integrations'),
  });

  const rzpSummary = intData?.razorpay;
  const rzpRow = (intData?.integrations || []).find((i: any) => i.provider === 'razorpay');

  useEffect(() => {
    if (rzpSummary) {
      setRzpForm((prev) => ({
        ...prev,
        keyId: rzpSummary.keyId || '',
        keySecret: '',
        webhookSecret: '',
        advancePercent: Number(rzpSummary.advancePercent ?? 30),
        isEnabled: Boolean(rzpSummary.isEnabled ?? true),
      }));
    }
  }, [rzpSummary?.keyId, rzpSummary?.advancePercent, rzpSummary?.isEnabled]);

  const saveRzpMut = useMutation({
    mutationFn: (opts: { verifyNow?: boolean; clearCredentials?: boolean }) =>
      apiFetch('/integrations/razorpay', {
        method: 'PATCH',
        body: opts.clearCredentials
          ? { clearCredentials: true }
          : {
              keyId: rzpForm.keyId.trim(),
              keySecret: rzpForm.keySecret.trim() || undefined,
              webhookSecret: rzpForm.webhookSecret.trim() || undefined,
              advancePercent: Number(rzpForm.advancePercent),
              isEnabled: rzpForm.isEnabled,
              verifyNow: Boolean(opts.verifyNow),
            },
      }),
    onSuccess: (res: any, vars) => {
      qc.invalidateQueries({ queryKey: ['settings-integrations'] });
      qc.invalidateQueries({ queryKey: ['settings-audit'] });
      setRzpForm((prev) => ({ ...prev, keySecret: '', webhookSecret: '' }));
      if (vars.clearCredentials) {
        setBanner({ type: 'warn', text: 'Razorpay credentials cleared. Direct bookings will hold as Tentative until reconfigured.' });
      } else if (res.verification) {
        setBanner({
          type: res.verification.ok ? 'ok' : 'err',
          text: res.verification.message,
        });
      } else {
        setBanner({
          type: 'ok',
          text: 'Razorpay settings saved with AES-256-GCM encryption.',
        });
      }
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Failed to save Razorpay configuration' }),
  });

  const inviteMut = useMutation({
    mutationFn: () =>
      apiFetch('/users', {
        method: 'POST',
        body: {
          ...inviteForm,
          propertyIds: inviteForm.accessAllProperties ? [] : user?.properties?.[0]?.id ? [user.properties[0].id] : [],
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings-users'] });
      setInviteOpen(false);
      setInviteForm({ fullName: '', email: '', password: '', phone: '', roleSlug: 'receptionist', accessAllProperties: false });
      setBanner({ type: 'ok', text: 'Staff login created and assigned to role permissions.' });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not create user' }),
  });

  const deleteUserMut = useMutation({
    mutationFn: (targetId: string) => apiFetch(`/users/${targetId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings-users'] });
      qc.invalidateQueries({ queryKey: ['settings-audit'] });
      setBanner({ type: 'ok', text: 'Staff login removed.' });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not remove user' }),
  });

  const updateUserMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      apiFetch(`/users/${id}`, { method: 'PATCH', body: payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings-users'] });
      qc.invalidateQueries({ queryKey: ['settings-audit'] });
      setEditUser(null);
      setBanner({ type: 'ok', text: 'User account, role, and access status updated.' });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not update user' }),
  });

  const resetPwdMut = useMutation({
    mutationFn: ({ id, newPassword, regenerate }: { id: string; newPassword?: string; regenerate?: boolean }) =>
      apiFetch(`/users/${id}/reset-password`, { method: 'POST', body: { newPassword, regenerate } }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['settings-audit'] });
      setPwdUser(null);
      setNewPwdInput('');
      if (res.generatedPassword) {
        setGeneratedPwdBanner({ email: res.email, password: res.generatedPassword });
        setBanner({ type: 'ok', text: `New temporary password generated for ${res.email}. Copy it from the box below.` });
      } else {
        setBanner({ type: 'ok', text: `Password updated for ${res.email}.` });
      }
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not reset password' }),
  });

  const { data: rolesData } = useQuery({
    queryKey: ['settings-roles'],
    queryFn: () => apiFetch('/roles'),
    enabled: tab === 'users',
  });

  const saveRoleMut = useMutation({
    mutationFn: () => {
      if (!roleModal) throw new Error('No role selected');
      if (roleModal.mode === 'create') {
        return apiFetch('/roles', {
          method: 'POST',
          body: { name: roleModal.name, permissionCodes: roleModal.permissions },
        });
      }
      return apiFetch(`/roles/${roleModal.id}/permissions`, {
        method: 'PATCH',
        body: { name: roleModal.name, permissionCodes: roleModal.permissions },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['settings-roles'] });
      qc.invalidateQueries({ queryKey: ['settings-users'] });
      qc.invalidateQueries({ queryKey: ['settings-audit'] });
      setRoleModal(null);
      setBanner({ type: 'ok', text: 'Role and dedicated granular permissions saved.' });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not save role' }),
  });

  const { data: smData } = useQuery({
    queryKey: ['super-master-config'],
    queryFn: () => apiFetch('/super-master/config'),
    enabled: Boolean(user?.isSuperAdmin),
  });

  const toggleFeatureMut = useMutation({
    mutationFn: (featureFlags: Record<string, boolean>) =>
      apiFetch('/super-master/features', { method: 'PATCH', body: { featureFlags } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['super-master-config'] });
      refreshMe();
      setBanner({ type: 'ok', text: 'Feature visibility updated in real time across all connected users.' });
    },
  });

  const togglePropertyMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'active' | 'disabled' }) =>
      apiFetch(`/super-master/properties/${id}/status`, { method: 'PATCH', body: { status } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['super-master-config'] });
      refreshMe();
      setBanner({ type: 'ok', text: 'Property active/disabled status updated across the platform.' });
    },
  });

  const { data: usersData } = useQuery({
    queryKey: ['settings-users'],
    queryFn: () => apiFetch('/users'),
  });

  const { data: auditData } = useQuery({
    queryKey: ['settings-audit'],
    queryFn: () => apiFetch('/audit-logs'),
  });

  const testMut = useMutation({
    mutationFn: (provider: string) => apiFetch(`/integrations/${provider}/test`, { method: 'POST' }),
    onSuccess: (res: any) => {
      setBanner({ type: res.ok ? 'ok' : 'warn', text: res.message });
      qc.invalidateQueries({ queryKey: ['settings-integrations'] });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Connection test failed' }),
  });

  const apiOrigin = API_BASE.startsWith('http')
    ? API_BASE.replace(/\/api\/v1\/?$/, '')
    : typeof window !== 'undefined'
      ? window.location.origin
      : '';
  const webhookUrl = `${apiOrigin}${rzpSummary?.webhookPath || '/api/v1/public/booking/webhooks/razorpay'}`;
  const liveDetectedMode = rzpForm.keyId.startsWith('rzp_live_')
    ? 'LIVE'
    : rzpForm.keyId.startsWith('rzp_test_')
      ? 'TEST'
      : null;

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Settings className="w-6 h-6 text-[#050A32]" /> Resort Admin Settings, Payments &amp; Access
            </h1>
            <p className="text-sm text-slate-500">
              Configure Razorpay payment credentials, external integrations, staff role logins, and audit logs.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
            {[
              ...(!user?.isSuperAdmin
                ? [{ id: 'razorpay', label: 'Razorpay Gateway', icon: CreditCard }]
                : [{ id: 'super_master', label: 'Super Master Controls', icon: Sliders }]),
              { id: 'integrations', label: 'Integrations', icon: Plug },
              ...(user?.isSuperAdmin ? [{ id: 'razorpay', label: 'Tenant Razorpay', icon: CreditCard }] : []),
              { id: 'users', label: 'Users & RBAC', icon: Shield },
              { id: 'audit', label: 'Audit Logs', icon: FileText },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
                    tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {banner && (
          <div
            className={`p-3.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
              banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : banner.type === 'err'
                  ? 'bg-red-50 border-red-200 text-red-900'
                  : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {banner.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 shrink-0" />
              )}
              <span>{banner.text}</span>
            </div>
            <button onClick={() => setBanner(null)} className="text-slate-400 hover:text-slate-700">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* ADMIN PORTAL — RAZORPAY PAYMENT GATEWAY CONFIGURATION */}
        {tab === 'razorpay' && (
          <div className="grid lg:grid-cols-3 gap-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveRzpMut.mutate({ verifyNow: true });
              }}
              className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <CreditCard className="w-5 h-5 text-[#F00018]" /> Razorpay Payment Gateway Configuration
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Managed directly by Resort Admin. Secret keys are encrypted at rest with AES-256-GCM and never exposed in plain text.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {rzpSummary?.mode && rzpSummary.mode !== 'unconfigured' && (
                    <span
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                        rzpSummary.mode === 'live' ? 'bg-red-100 text-[#F00018]' : 'bg-blue-50 text-blue-700'
                      }`}
                    >
                      {rzpSummary.mode} MODE
                    </span>
                  )}
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold uppercase ${
                      rzpRow?.status === 'connected'
                        ? 'bg-emerald-50 text-emerald-700'
                        : rzpRow?.status === 'error'
                          ? 'bg-red-50 text-red-700'
                          : 'bg-amber-50 text-amber-800'
                    }`}
                  >
                    {(rzpRow?.status || 'not_configured').replace(/_/g, ' ')}
                  </span>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">Razorpay Key ID (API Key) *</label>
                    {liveDetectedMode && (
                      <span className="text-[11px] font-bold text-slate-500">
                        Detected: <strong className="text-[#050A32]">{liveDetectedMode}</strong>
                      </span>
                    )}
                  </div>
                  <input
                    required
                    placeholder="rzp_test_xxxxxxxxxxxxxx or rzp_live_xxxxxxxxxxxxxx"
                    value={rzpForm.keyId}
                    onChange={(e) => setRzpForm({ ...rzpForm, keyId: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Razorpay Key Secret {rzpSummary?.hasKeySecret ? '' : '*'}
                    </label>
                    {rzpSummary?.hasKeySecret && (
                      <span className="text-[11px] text-emerald-700 font-mono">
                        Saved: {rzpSummary.keySecretMasked}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showKeySecret ? 'text' : 'password'}
                      required={!rzpSummary?.hasKeySecret}
                      placeholder={
                        rzpSummary?.hasKeySecret
                          ? 'Leave blank to keep saved secret'
                          : 'Enter Razorpay Key Secret'
                      }
                      value={rzpForm.keySecret}
                      onChange={(e) => setRzpForm({ ...rzpForm, keySecret: e.target.value })}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowKeySecret((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showKeySecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">Webhook Secret (Recommended)</label>
                    {rzpSummary?.hasWebhookSecret && (
                      <span className="text-[11px] text-emerald-700 font-mono">
                        Saved: {rzpSummary.webhookSecretMasked}
                      </span>
                    )}
                  </div>
                  <div className="relative">
                    <input
                      type={showWebhookSecret ? 'text' : 'password'}
                      placeholder={
                        rzpSummary?.hasWebhookSecret
                          ? 'Leave blank to keep saved webhook secret'
                          : 'Enter Razorpay Webhook Secret'
                      }
                      value={rzpForm.webhookSecret}
                      onChange={(e) => setRzpForm({ ...rzpForm, webhookSecret: e.target.value })}
                      className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowWebhookSecret((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showWebhookSecret ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Online Payment Collection (% of Total Booking)
                  </label>
                  <select
                    value={rzpForm.advancePercent}
                    onChange={(e) => setRzpForm({ ...rzpForm, advancePercent: Number(e.target.value) })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
                  >
                    <option value={100}>100% — Full Booking Amount Upfront (Recommended)</option>
                    <option value={50}>50% — Half Advance Online, Balance at Check-in</option>
                    <option value={30}>30% — Standard Advance Online, Balance at Check-in</option>
                    <option value={25}>25% — Minimum Reservation Deposit</option>
                  </select>
                </div>

                <div className="flex items-end">
                  <label className="w-full p-3 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-50">
                    <div>
                      <div className="text-xs font-bold text-slate-800">Enable Online Checkout on /book</div>
                      <div className="text-[11px] text-slate-500">Open Razorpay UPI / Card modal for guests</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={rzpForm.isEnabled}
                      onChange={(e) => setRzpForm({ ...rzpForm, isEnabled: e.target.checked })}
                      className="w-4 h-4 accent-[#F00018]"
                    />
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={saveRzpMut.isPending}
                    className="px-5 py-2.5 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-bold"
                  >
                    {saveRzpMut.isPending ? 'Saving & Verifying...' : 'Save & Verify with Razorpay'}
                  </button>
                  <button
                    type="button"
                    disabled={saveRzpMut.isPending}
                    onClick={() => saveRzpMut.mutate({ verifyNow: false })}
                    className="px-4 py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold"
                  >
                    Save Only
                  </button>
                  <button
                    type="button"
                    disabled={testMut.isPending}
                    onClick={() => testMut.mutate('razorpay')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 hover:bg-slate-50 text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" /> Test Connection
                  </button>
                </div>

                {rzpSummary?.isConfigured && (
                  <button
                    type="button"
                    disabled={saveRzpMut.isPending}
                    onClick={() => {
                      if (window.confirm('Clear saved Razorpay credentials? Online checkout will pause until re-entered.')) {
                        saveRzpMut.mutate({ clearCredentials: true });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Clear Keys
                  </button>
                )}
              </div>
            </form>

            {/* Setup Guidance & Webhook Card */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center gap-2 text-[#050A32] font-bold text-sm">
                <Lock className="w-4 h-4 text-[#F00018]" /> Quick Setup &amp; Webhook URL
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                In your <strong>Razorpay Dashboard</strong>, go to{' '}
                <strong>Account &amp; Settings → Website and app settings → API Keys</strong> to generate your{' '}
                <code className="bg-slate-100 px-1 rounded">Key ID</code> and{' '}
                <code className="bg-slate-100 px-1 rounded">Key Secret</code>.
              </p>

              <div className="space-y-1.5">
                <div className="text-[11px] font-bold uppercase text-slate-500">Your Razorpay Webhook Endpoint</div>
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 font-mono text-[11px] text-slate-700 break-all">
                  {webhookUrl}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(webhookUrl);
                    setCopiedWebhook(true);
                    setTimeout(() => setCopiedWebhook(false), 2000);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#050A32] hover:underline"
                >
                  <Copy className="w-3.5 h-3.5" /> {copiedWebhook ? 'Copied Webhook URL!' : 'Copy Webhook URL'}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-xs text-slate-600">
                <div className="font-bold text-slate-800">Webhook Events to Enable:</div>
                <ul className="list-disc pl-4 space-y-0.5 font-mono text-[11px]">
                  <li>payment.captured</li>
                  <li>payment.failed</li>
                  <li>order.paid</li>
                  <li>refund.processed</li>
                </ul>
              </div>

              {rzpRow?.last_error && (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-900">
                  <strong>Last Status Note:</strong> {rzpRow.last_error}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'super_master' && user?.isSuperAdmin && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="font-bold text-slate-900">Super Master — Property Enable / Disable</h2>
                <p className="text-xs text-slate-500">
                  Disable any property instantly from the dashboard; disabled properties are hidden from Admin/Staff and Public Booking.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                {(smData?.properties || []).map((p: any) => {
                  const isActive = p.status === 'active';
                  return (
                    <div key={p.id} className="p-4 rounded-xl border border-slate-200 flex items-center justify-between gap-3">
                      <div>
                        <div className="font-bold text-sm text-slate-900">{p.name} ({p.code})</div>
                        <div className="text-xs text-slate-500">{p.city}, {p.state} · Status: <strong className="uppercase">{p.status}</strong></div>
                      </div>
                      <button
                        onClick={() => togglePropertyMut.mutate({ id: p.id, status: isActive ? 'disabled' : 'active' })}
                        className={`px-3.5 py-2 rounded-xl text-xs font-bold ${
                          isActive ? 'bg-red-50 text-[#F00018] border border-red-200' : 'bg-emerald-600 text-white'
                        }`}
                      >
                        {isActive ? 'Disable Property' : 'Enable Property'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div>
                <h2 className="font-bold text-slate-900">Super Master — Module &amp; Feature Visibility Switches</h2>
                <p className="text-xs text-slate-500">
                  Turn any module OFF to completely hide it from the frontend navigation for Admin &amp; Staff in real time.
                </p>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {Object.entries(smData?.featureFlags || {}).map(([key, enabled]) => (
                  <label
                    key={key}
                    className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between cursor-pointer hover:bg-slate-50"
                  >
                    <span className="text-xs font-bold uppercase tracking-wide text-slate-800">
                      {key.replace(/_/g, ' ')}
                    </span>
                    <input
                      type="checkbox"
                      checked={Boolean(enabled)}
                      onChange={(e) => toggleFeatureMut.mutate({ [key]: e.target.checked })}
                      className="w-4 h-4 accent-[#F00018]"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'integrations' && (
          <div className="grid md:grid-cols-2 gap-4">
            {(intData?.integrations || []).map((ig: any) => (
              <div key={ig.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-bold text-slate-900">{ig.display_name}</h3>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold uppercase ${
                        ig.status === 'connected'
                          ? 'bg-emerald-50 text-emerald-700'
                          : ig.status === 'error'
                            ? 'bg-red-50 text-red-700'
                            : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {ig.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {ig.last_error || 'Configure provider credentials to activate live sync.'}
                  </p>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 gap-2">
                  <span className="text-[11px] font-mono text-slate-400">Adapter: {ig.provider}</span>
                  <div className="flex items-center gap-2">
                    {ig.provider === 'razorpay' && (
                      <button
                        onClick={() => setTab('razorpay')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-semibold"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Configure Keys
                      </button>
                    )}
                    <button
                      onClick={() => testMut.mutate(ig.provider)}
                      disabled={testMut.isPending}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Test Connection
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-4">
            {generatedPwdBanner && (
              <div className="p-4 rounded-2xl bg-[#050A32] text-white flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="text-cyan-300 font-bold uppercase text-[10px]">Regenerated Password — Copy Now</div>
                  <div className="mt-0.5">
                    Account: <strong>{generatedPwdBanner.email}</strong> · Password:{' '}
                    <code className="px-2 py-0.5 rounded bg-white/15 font-mono font-bold text-sm">{generatedPwdBanner.password}</code>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => navigator.clipboard?.writeText(generatedPwdBanner.password)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F00018] text-white font-bold"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy Password
                  </button>
                  <button onClick={() => setGeneratedPwdBanner(null)} className="p-1 text-slate-300 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* System Roles & Active/Disabled Account Summary */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="font-bold text-slate-900 text-sm">Roles &amp; Account Status Directory</h2>
                  <p className="text-xs text-slate-500">
                    Active accounts: <strong>{(usersData?.users || []).filter((u: any) => u.status === 'active').length}</strong> · Disabled accounts:{' '}
                    <strong>{(usersData?.users || []).filter((u: any) => u.status !== 'active').length}</strong>
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setRoleModal({ mode: 'create', name: '', permissions: ['dashboard:view'] })}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#050A32] text-white text-xs font-bold"
                  >
                    <Shield className="w-3.5 h-3.5" /> + Create Custom Role
                  </button>
                  <button
                    onClick={() => setInviteOpen(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
                  >
                    <UserPlus className="w-4 h-4" /> Create Staff Login
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {(rolesData?.roles || []).map((r: any) => {
                  const activeCnt = (usersData?.users || []).filter(
                    (u: any) => u.status === 'active' && (u.role_slugs || []).includes(r.slug),
                  ).length;
                  const disabledCnt = (usersData?.users || []).filter(
                    (u: any) => u.status !== 'active' && (u.role_slugs || []).includes(r.slug),
                  ).length;
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() =>
                        r.slug !== 'super_admin' &&
                        setRoleModal({ mode: 'edit', id: r.id, name: r.name, permissions: r.permissions || [] })
                      }
                      className="px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-xs text-left transition"
                      title="Click to configure dedicated permissions for this role"
                    >
                      <span className="font-bold text-slate-800">{r.name}</span>
                      <span className="ml-2 font-mono text-[11px] text-emerald-700">{activeCnt} active</span>
                      {disabledCnt > 0 && <span className="ml-1.5 font-mono text-[11px] text-red-600">{disabledCnt} disabled</span>}
                      <span className="ml-1.5 text-[10px] text-slate-400">({(r.permissions || []).length} controls)</span>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100">
                {(['all', 'active', 'disabled'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setUserStatusFilter(st)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize ${
                      userStatusFilter === st ? 'bg-[#050A32] text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {st.charAt(0).toUpperCase() + st.slice(1)} Accounts
                  </button>
                ))}
              </div>
            </div>

            <div className="md:hidden space-y-3">
              {(usersData?.users || [])
                .filter((u: any) => userStatusFilter === 'all' || u.status === userStatusFilter)
                .map((u: any) => {
                const isProtected = u.is_super_admin && !user?.isSuperAdmin;
                const canDelete = hasPermission('users:delete') && u.id !== user?.id && !u.is_super_admin;
                return (
                  <div key={u.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{u.full_name}</div>
                        <div className="text-xs text-slate-500">{u.email}</div>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${u.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{u.status}</span>
                    </div>
                    <div className="text-xs text-slate-700 font-medium">{(u.roles || []).join(', ')}</div>
                    <div className="text-[11px] text-slate-500">{u.access_all_properties ? 'All Properties (Account-Wide)' : 'Restricted Property Scope'}</div>
                    {!isProtected && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setEditUser({ id: u.id, email: u.email, fullName: u.full_name || '', phone: u.phone || '', roleSlug: u.role_slugs?.[0] || 'receptionist', accessAllProperties: Boolean(u.access_all_properties), status: u.status })}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setPwdUser(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 text-indigo-700"
                        >
                          <KeyRound className="w-3 h-3" /> Password
                        </button>
                        {u.id !== user?.id && (
                          <button
                            type="button"
                            onClick={() => updateUserMut.mutate({ id: u.id, payload: { status: u.status === 'active' ? 'disabled' : 'active' } })}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-amber-50 text-amber-800"
                          >
                            <Power className="w-3 h-3" /> {u.status === 'active' ? 'Disable' : 'Activate'}
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              if (window.confirm(`Remove staff login for ${u.email}?`)) {
                                deleteUserMut.mutate(u.id);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-red-700 bg-red-50"
                          >
                            <Trash2 className="w-3 h-3" /> Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">User</th>
                    <th className="px-4 py-3">Roles</th>
                    <th className="px-4 py-3">Property Scope</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Admin Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(usersData?.users || [])
                    .filter((u: any) => userStatusFilter === 'all' || u.status === userStatusFilter)
                    .map((u: any) => {
                    const isProtected = u.is_super_admin && !user?.isSuperAdmin;
                    const canDelete = hasPermission('users:delete') && u.id !== user?.id && !u.is_super_admin;
                    return (
                      <tr key={u.id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{u.full_name}</div>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium">{(u.roles || []).join(', ')}</td>
                        <td className="px-4 py-3 text-xs">
                          {u.access_all_properties ? 'All Properties (Account-Wide)' : 'Restricted Property Scope'}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold capitalize ${u.status === 'active' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                            {u.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                          {isProtected ? (
                            <span className="text-xs text-slate-400">Protected</span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => setEditUser({ id: u.id, email: u.email, fullName: u.full_name || '', phone: u.phone || '', roleSlug: u.role_slugs?.[0] || 'receptionist', accessAllProperties: Boolean(u.access_all_properties), status: u.status })}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setPwdUser(u)}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                              >
                                <KeyRound className="w-3.5 h-3.5" /> Password
                              </button>
                              {u.id !== user?.id && (
                                <button
                                  type="button"
                                  onClick={() => updateUserMut.mutate({ id: u.id, payload: { status: u.status === 'active' ? 'disabled' : 'active' } })}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-amber-800 hover:bg-amber-50"
                                >
                                  <Power className="w-3.5 h-3.5" /> {u.status === 'active' ? 'Disable' : 'Activate'}
                                </button>
                              )}
                              {canDelete && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (window.confirm(`Remove staff login for ${u.email}?`)) {
                                      deleteUserMut.mutate(u.id);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-red-700 hover:bg-red-50"
                                >
                                  <Trash2 className="w-3.5 h-3.5" /> Delete
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'audit' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-left font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Module</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(auditData?.auditLogs || []).map((log: any) => (
                  <tr key={log.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{new Date(log.created_at).toLocaleString()}</td>
                    <td className="px-4 py-2.5 font-medium">{log.user_name}</td>
                    <td className="px-4 py-2.5 uppercase font-semibold">{log.module}</td>
                    <td className="px-4 py-2.5">{log.action}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500">{log.record_id || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Custom Role & Granular Permission Controls Modal */}
      {roleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl p-6 max-w-2xl w-full space-y-4 shadow-2xl my-auto">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h3 className="font-bold text-slate-900">
                  {roleModal.mode === 'create' ? 'Create Custom Role & Dedicated Controls' : `Configure Role Controls — ${roleModal.name}`}
                </h3>
                <p className="text-xs text-slate-500">Select exact module-level permissions granted to this role.</p>
              </div>
              <button onClick={() => setRoleModal(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <input
              required
              placeholder="Role Name (e.g. Chief Cashier, Store Auditor, Event Manager)"
              value={roleModal.name}
              onChange={(e) => setRoleModal({ ...roleModal, name: e.target.value })}
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
            />
            <div className="max-h-80 overflow-y-auto grid sm:grid-cols-2 gap-3 pr-1">
              {Object.entries<any[]>(
                (rolesData?.permissions || []).reduce((acc: Record<string, any[]>, p: any) => {
                  if (!acc[p.module]) acc[p.module] = [];
                  acc[p.module].push(p);
                  return acc;
                }, {} as Record<string, any[]>),
              ).map(([mod, perms]) => (
                <div key={mod} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[#050A32]">{mod}</div>
                  {perms.map((p: any) => {
                    const checked = roleModal.permissions.includes(p.code);
                    return (
                      <label key={p.code} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const next = e.target.checked
                              ? [...roleModal.permissions, p.code]
                              : roleModal.permissions.filter((c) => c !== p.code);
                            setRoleModal({ ...roleModal, permissions: next });
                          }}
                          className="accent-[#F00018]"
                        />
                        <span className="font-mono text-[11px]">{p.code}</span>
                      </label>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="flex justify-between items-center pt-3 border-t">
              <span className="text-xs text-slate-500 font-mono">{roleModal.permissions.length} control(s) selected</span>
              <div className="flex gap-2">
                <button type="button" onClick={() => setRoleModal(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button
                  type="button"
                  disabled={!roleModal.name.trim() || saveRoleMut.isPending}
                  onClick={() => saveRoleMut.mutate()}
                  className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold disabled:opacity-50"
                >
                  {saveRoleMut.isPending ? 'Saving...' : 'Save Role Controls'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit User Account & Role Modal */}
      {editUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Edit User — {editUser.email}</h3>
              <button onClick={() => setEditUser(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateUserMut.mutate({
                  id: editUser.id,
                  payload: {
                    fullName: editUser.fullName,
                    phone: editUser.phone,
                    roleSlug: editUser.roleSlug,
                    accessAllProperties: editUser.accessAllProperties,
                    status: editUser.status,
                  },
                });
              }}
              className="space-y-3"
            >
              <input required placeholder="Full Name" value={editUser.fullName} onChange={(e) => setEditUser({ ...editUser, fullName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input placeholder="Phone" value={editUser.phone} onChange={(e) => setEditUser({ ...editUser, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <select
                value={editUser.roleSlug}
                onChange={(e) => setEditUser({ ...editUser, roleSlug: e.target.value, accessAllProperties: e.target.value === 'cashier' ? true : editUser.accessAllProperties })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="cashier">Cashier (Complete Resort Cash Flow — All Properties)</option>
                <option value="org_owner">Organization Owner</option>
                <option value="property_manager">Property Manager</option>
                <option value="front_office_manager">Front Office Manager</option>
                <option value="receptionist">Receptionist</option>
                <option value="housekeeping_staff">Housekeeping Staff</option>
                <option value="restaurant_manager">Restaurant Manager</option>
                <option value="kitchen_staff">Kitchen Staff (KDS)</option>
                <option value="inventory_manager">Inventory Manager</option>
                <option value="hr_manager">HR Manager</option>
                <option value="accountant">Accountant</option>
                <option value="management_viewer">Management Viewer</option>
              </select>
              <select value={editUser.status} onChange={(e) => setEditUser({ ...editUser, status: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={editUser.accessAllProperties} onChange={(e) => setEditUser({ ...editUser, accessAllProperties: e.target.checked })} className="accent-[#F00018]" />
                Grant access to all properties (Account-Wide)
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditUser(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" disabled={updateUserMut.isPending} className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">
                  {updateUserMut.isPending ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Admin Change / Regenerate Password Modal */}
      {pwdUser && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Change / Regenerate Password</h3>
              <button onClick={() => setPwdUser(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <p className="text-xs text-slate-500">
              Reset password for <strong>{pwdUser.full_name}</strong> ({pwdUser.email}). Enter a custom password or click Regenerate to auto-generate a secure one.
            </p>
            <input
              type="password"
              minLength={8}
              placeholder="Enter custom password (min 8 chars)..."
              value={newPwdInput}
              onChange={(e) => setNewPwdInput(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
            />
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={resetPwdMut.isPending}
                onClick={() => resetPwdMut.mutate({ id: pwdUser.id, regenerate: true })}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold"
              >
                <KeyRound className="w-3.5 h-3.5" /> Regenerate Random Password
              </button>
              <button
                type="button"
                disabled={resetPwdMut.isPending || newPwdInput.trim().length < 8}
                onClick={() => resetPwdMut.mutate({ id: pwdUser.id, newPassword: newPwdInput.trim(), regenerate: false })}
                className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold disabled:opacity-40"
              >
                Set Custom Password
              </button>
            </div>
          </div>
        </div>
      )}

      {inviteOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Create Role-Scoped Staff Login</h3>
              <button onClick={() => setInviteOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                inviteMut.mutate();
              }}
              className="space-y-3"
            >
              <input required placeholder="Full Name *" value={inviteForm.fullName} onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input type="email" required placeholder="Login Email *" value={inviteForm.email} onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <input type="password" required minLength={8} placeholder="Temporary Password (min 8 chars) *" value={inviteForm.password} onChange={(e) => setInviteForm({ ...inviteForm, password: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <select
                value={inviteForm.roleSlug}
                onChange={(e) => {
                  const nextRole = e.target.value;
                  setInviteForm({
                    ...inviteForm,
                    roleSlug: nextRole,
                    accessAllProperties: nextRole === 'cashier' ? true : inviteForm.accessAllProperties,
                  });
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="cashier">Cashier (Complete Resort Cash Flow — All Properties)</option>
                <option value="property_manager">Property Manager</option>
                <option value="front_office_manager">Front Office Manager</option>
                <option value="receptionist">Receptionist</option>
                <option value="housekeeping_staff">Housekeeping Staff</option>
                <option value="restaurant_manager">Restaurant Manager</option>
                <option value="kitchen_staff">Kitchen Staff (KDS)</option>
                <option value="inventory_manager">Inventory Manager</option>
                <option value="hr_manager">HR Manager</option>
                <option value="accountant">Accountant</option>
                <option value="management_viewer">Management Viewer</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={inviteForm.accessAllProperties} onChange={(e) => setInviteForm({ ...inviteForm, accessAllProperties: e.target.checked })} className="accent-[#F00018]" />
                Grant access to all active properties (otherwise scoped to primary property)
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setInviteOpen(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" disabled={inviteMut.isPending} className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">
                  {inviteMut.isPending ? 'Creating...' : 'Create Login'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
