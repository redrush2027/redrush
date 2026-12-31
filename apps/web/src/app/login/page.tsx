'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { ShieldCheck, ArrowRight, ExternalLink, Eye, EyeOff, ChevronDown, ChevronUp } from 'lucide-react';

const ROLE_PRESETS = [
  {
    label: 'Organization Owner',
    sub: 'All Properties',
    email: 'owner@redrushadventureresort.com',
    pass: 'RedRush@2026!',
    tone: 'bg-slate-50 hover:bg-slate-100 border-slate-200',
  },
  {
    label: 'Receptionist',
    sub: 'Resort Only',
    email: 'frontdesk@redrushadventureresort.com',
    pass: 'FrontDesk@2026!',
    tone: 'bg-slate-50 hover:bg-slate-100 border-slate-200',
  },
  {
    label: 'Housekeeping Staff',
    sub: 'Status Board & Tasks',
    email: 'housekeeping@redrushadventureresort.com',
    pass: 'Housekeeping@2026!',
    tone: 'bg-emerald-50/70 hover:bg-emerald-50 border-emerald-200',
  },
  {
    label: 'POS Cashier',
    sub: 'Restaurant & Billing',
    email: 'cashier@redrushadventureresort.com',
    pass: 'Cashier@2026!',
    tone: 'bg-amber-50/70 hover:bg-amber-50 border-amber-200',
  },
  {
    label: 'Kitchen Staff',
    sub: 'KDS / KOT Display',
    email: 'kitchen@redrushadventureresort.com',
    pass: 'Kitchen@2026!',
    tone: 'bg-red-50/70 hover:bg-red-50 border-red-200',
  },
  {
    label: 'Rentcot Super Admin',
    sub: 'Platform Controls',
    email: 'admin@rentcot.com',
    pass: 'Rentcot@2026!',
    tone: 'bg-blue-50/70 hover:bg-blue-50 border-blue-200',
  },
];

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('owner@redrushadventureresort.com');
  const [password, setPassword] = useState('RedRush@2026!');
  const [showPassword, setShowPassword] = useState(false);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const signedInUser = await login(email, password);
      const roleSlugs = (signedInUser.roles || []).map((r) => r.slug);
      if (roleSlugs.includes('kitchen_staff')) {
        router.replace('/kitchen');
      } else if (roleSlugs.includes('cashier')) {
        router.replace('/pos');
      } else if (roleSlugs.includes('housekeeping_staff')) {
        router.replace('/board');
      } else {
        router.replace('/');
      }
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col lg:grid lg:grid-cols-2 bg-[#F5F6FA] overflow-x-clip">
      {/* Mobile & Tablet Compact Navy Header (Keeps Sign-In Form Immediately Above the Fold) */}
      <header className="lg:hidden bg-[#050A32] text-white px-5 pt-6 pb-10 sm:pt-8 sm:pb-12 text-center relative">
        <div className="flex flex-col items-center gap-3 max-w-md mx-auto">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-medium text-cyan-300">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            Rentcot Resort OS
          </div>
          <img
            src="/brands/red-rush/red-rush-original.png"
            alt="Red Rush Adventure Resort"
            className="h-14 sm:h-16 w-auto object-contain"
          />
          <p className="text-xs sm:text-sm text-slate-300 max-w-xs">
            Red Rush Adventure Resort &amp; Adventure Park
          </p>
        </div>
      </header>

      {/* Desktop Split-Screen Brand Panel */}
      <aside className="hidden lg:flex bg-[#050A32] text-white p-12 xl:p-14 flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-xs font-medium text-cyan-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            Rentcot Resort OS · Enterprise Multi-Tenant SaaS
          </div>
        </div>

        <div className="my-12 space-y-6">
          <img
            src="/brands/red-rush/red-rush-original.png"
            alt="Red Rush Adventure Resort Official Logo"
            className="max-w-sm w-full object-contain"
          />
          <div className="space-y-2 max-w-md">
            <h1 className="text-2xl font-bold tracking-tight">
              Unified Hospitality Operating System
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Manage <strong>Red Rush Adventure Resort</strong> and{' '}
              <strong>Red Rush Adventure Park</strong> from one centralized command center:
              PMS, Accommodation Management, Front Desk, POS, Kitchen Display, QR Inventory, CRM, HRMS &amp; Analytics.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-6 border-t border-white/10 text-xs text-slate-400">
          <span>RED RUSH VENTURES · GSTIN: 36COBPK6401E1ZD</span>
          <Link
            href="/book"
            className="inline-flex items-center gap-1.5 text-white hover:text-[#F00018] font-medium transition"
          >
            Guest Direct Booking Engine <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>
      </aside>

      {/* Right / Main Sign-In Form Area */}
      <main className="flex-1 flex flex-col items-center justify-start lg:justify-center px-4 sm:px-6 pb-8 -mt-6 lg:mt-0 lg:p-12">
        <div className="w-full max-w-md bg-white rounded-2xl shadow-lg lg:shadow-sm border border-slate-200 p-5 sm:p-8 space-y-5 sm:space-y-6 relative z-10">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Sign in to workspace</h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Enter your Rentcot Resort OS credentials to continue.
            </p>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                Work Email
              </label>
              <input
                id="login-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@redrushadventureresort.com"
                className="w-full px-3.5 py-3 sm:py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#050A32] focus:border-[#050A32]"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[11px] sm:text-xs font-semibold uppercase tracking-wider text-slate-600 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-3.5 pr-11 py-3 sm:py-2.5 rounded-xl border border-slate-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#050A32] focus:border-[#050A32]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full flex items-center justify-center gap-2 min-h-[46px] py-3 px-4 rounded-xl bg-[#F00018] hover:bg-[#d10015] active:scale-[0.99] text-white font-bold text-sm shadow-sm transition disabled:opacity-60"
            >
              {submitting ? 'Authenticating...' : 'Sign In'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Collapsible Quick Role Presets on Mobile/Tablet, Always Visible on Desktop */}
          <div className="pt-4 border-t border-slate-100 space-y-2.5">
            <button
              type="button"
              onClick={() => setPresetsOpen((v) => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-600 lg:pointer-events-none"
            >
              <span>Quick Role Presets (Dev Seed Accounts)</span>
              <span className="lg:hidden inline-flex items-center gap-1 text-[#050A32]">
                {presetsOpen ? 'Hide' : 'Show'}
                {presetsOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            <div className={`${presetsOpen ? 'grid' : 'hidden'} lg:grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2 text-xs`}>
              {ROLE_PRESETS.map((preset) => {
                const selected = email === preset.email;
                return (
                  <button
                    key={preset.email}
                    type="button"
                    onClick={() => {
                      setEmail(preset.email);
                      setPassword(preset.pass);
                      setError('');
                    }}
                    className={`text-left px-3 py-2.5 rounded-xl border transition ${preset.tone} ${
                      selected ? 'ring-2 ring-[#050A32]/40' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <strong className="text-slate-900">{preset.label}</strong>
                      <span className="text-[10px] font-semibold text-slate-500 whitespace-nowrap">{preset.sub}</span>
                    </div>
                    <div className="text-[11px] text-slate-600 truncate mt-0.5">{preset.email}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Mobile & Tablet Footer Attribution + Booking Engine Link */}
        <div className="lg:hidden w-full max-w-md mt-5 text-center space-y-2 text-xs text-slate-500">
          <Link
            href="/book"
            className="inline-flex items-center gap-1.5 font-semibold text-[#050A32] hover:text-[#F00018] transition"
          >
            Open Guest Direct Booking Engine <ExternalLink className="w-3.5 h-3.5" />
          </Link>
          <div className="text-[11px] text-slate-400">
            RED RUSH VENTURES · GSTIN: 36COBPK6401E1ZD
          </div>
        </div>
      </main>
    </div>
  );
}
