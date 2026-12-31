'use client';

import React from 'react';
import { PolicyLayout } from '@/components/PolicyLayout';
import { MapPin, Phone, Mail, Clock, ShieldCheck } from 'lucide-react';

export default function ContactPage() {
  return (
    <PolicyLayout title="Contact Us & Grievance Redressal">
      <div className="grid sm:grid-cols-2 gap-5">
        <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <h2 className="text-base font-bold text-[#050A32] flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#F00018]" /> Registered Business &amp; Resort Address
          </h2>
          <p className="font-semibold text-slate-900">RED RUSH VENTURES</p>
          <p>Red Rush Adventure Resort &amp; Red Rush Adventure Park</p>
          <p>Sy No 97, Sarpanpally Lake Road,<br />Vikarabad, Telangana, India – 501121</p>
          <p className="font-mono text-xs text-slate-600 pt-1">GSTIN: 36COBPK6401E1ZD</p>
        </div>

        <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
          <h2 className="text-base font-bold text-[#050A32] flex items-center gap-2">
            <Phone className="w-4 h-4 text-[#F00018]" /> Reservations &amp; Support
          </h2>
          <p className="flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-slate-500" /> <strong>+91 95584 87878</strong> (Call &amp; WhatsApp)
          </p>
          <p className="flex items-center gap-2">
            <Mail className="w-3.5 h-3.5 text-slate-500" /> <strong>Booking@redrushadventureresort.com</strong>
          </p>
          <p className="flex items-center gap-2 text-xs text-slate-600 pt-1">
            <Clock className="w-3.5 h-3.5" /> Check-In: 02:00 PM | Check-Out: 11:00 AM
          </p>
          <p className="text-xs text-slate-600">Adventure Park: 09:00 AM – 06:00 PM IST</p>
        </div>
      </div>

      <section className="p-5 rounded-xl border border-slate-200 space-y-2">
        <h2 className="text-base font-bold text-[#050A32] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-600" /> Billing, Refunds &amp; Grievance Redressal Officer
        </h2>
        <p>
          For any payment deduction, refund status, or booking grievance, please contact our support desk quoting your{' '}
          <strong>Booking Reference ID</strong> and Razorpay payment reference:
        </p>
        <ul className="list-disc pl-5 space-y-1 text-sm">
          <li><strong>Entity:</strong> RED RUSH VENTURES</li>
          <li><strong>Email:</strong> Booking@redrushadventureresort.com</li>
          <li><strong>Phone:</strong> +91 95584 87878</li>
          <li><strong>Resolution SLA:</strong> Acknowledged within <strong>48 hours</strong>, resolved within <strong>5–7 business days</strong>.</li>
        </ul>
      </section>
    </PolicyLayout>
  );
}
