'use client';

import React from 'react';
import Link from 'next/link';
import { Phone, Mail, ArrowLeft } from 'lucide-react';

export function PolicyLayout({
  title,
  lastUpdated = 'December 31, 2026',
  children,
}: {
  title: string;
  lastUpdated?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#F5F6FA] text-slate-900 flex flex-col">
      <header className="bg-[#050A32] text-white">
        <div className="max-w-5xl mx-auto px-4 py-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <Link href="/book" className="flex items-center gap-3">
            <img
              src="/brands/red-rush/red-rush-original.png"
              alt="Red Rush Adventure Resort"
              className="h-12 object-contain"
            />
          </Link>
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-[#F00018]" /> +91 95584 87878
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Mail className="w-3.5 h-3.5 text-[#F00018]" /> Booking@redrushadventureresort.com
            </span>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-8 sm:py-10">
        <Link
          href="/book"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#050A32] hover:text-[#F00018] mb-5"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Direct Booking
        </Link>

        <article className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 sm:p-10 space-y-6">
          <div className="border-b-2 border-[#F00018] pb-4">
            <h1 className="text-2xl sm:text-3xl font-bold text-[#050A32]">{title}</h1>
            <p className="text-xs text-slate-500 mt-1">
              RED RUSH VENTURES · GSTIN: 36COBPK6401E1ZD · Last Updated: {lastUpdated}
            </p>
          </div>
          <div className="space-y-5 text-sm leading-relaxed text-slate-700">{children}</div>
        </article>
      </main>

      <footer className="bg-[#050A32] text-slate-300 mt-10">
        <div className="max-w-5xl mx-auto px-4 py-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
          <div>
            <strong className="text-white">RED RUSH VENTURES</strong> · Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana – 501121
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-4">
            <Link href="/terms" className="hover:text-white transition">Terms &amp; Conditions</Link>
            <Link href="/refund-policy" className="hover:text-white transition">Cancellation &amp; Refund Policy</Link>
            <Link href="/privacy" className="hover:text-white transition">Privacy Policy</Link>
            <Link href="/contact" className="hover:text-white transition">Contact Us</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
