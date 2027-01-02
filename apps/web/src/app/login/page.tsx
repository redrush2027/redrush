'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import { ShieldCheck, ArrowRight, ExternalLink, Eye, EyeOff } from 'lucide-react';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const signedInUser = await login(email.trim(), password, 'tenant');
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
      setError(err.message || 'Invalid credentials');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] flex flex-col lg:grid lg:grid-cols-2 bg-[#F5F6FA] overflow-x-clip">
      {/* Mobile & Tablet Compact Navy Header */}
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
            Red Rush Adventure Resort — Hospitality Operations
          </p>
        </div>
      </header>

      {/* Desktop Split-Screen Brand Panel */}
      <aside className="hidden lg:flex bg-[#050A32] text-white p-12 xl:p-14 flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-xs font-medium text-cyan-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            Rentcot Resort OS · Hospitality Operating System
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
              Unified Hospitality Command Center
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Manage <strong>Red Rush Adventure Resort</strong> operations in real time:
              PMS, Accommodation Board, Front Desk, POS &amp; Restaurant KDS, Store Inventory,
              Accounting &amp; Cash Flow, CRM, HRMS, and OTA Channel Sync.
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
        <div className="w-full max-w-md bg-white rounded-2xl shadow-lg lg:shadow-sm border border-slate-200 p-6 sm:p-8 space-y-6 relative z-10">
          <div className="space-y-1">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">Sign in to workspace</h2>
            <p className="text-xs sm:text-sm text-slate-500">
              Enter your assigned work email and password to continue.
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
                  placeholder="Enter your password"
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

          <div className="pt-4 border-t border-slate-100 text-center text-[11px] text-slate-400">
            Role-based security &amp; encrypted session protection enabled.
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
