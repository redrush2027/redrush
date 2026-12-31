'use client';

import React from 'react';
import { PolicyLayout } from '@/components/PolicyLayout';

export default function RefundPolicyPage() {
  return (
    <PolicyLayout title="Cancellation, Rescheduling & Refund Policy">
      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">1. Service Delivery (No Physical Return / Shipping Policy)</h2>
        <p>
          Red Rush Ventures provides hospitality accommodation, dining, event hosting, and recreational adventure services.{' '}
          <strong>No physical merchandise is shipped</strong>, and therefore physical product return or courier shipping policies do
          not apply. Booking confirmation vouchers and payment receipts are delivered digitally via screen confirmation, Email,
          and/or SMS/WhatsApp immediately upon successful payment verification.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-[#050A32]">2. Accommodation Cancellation &amp; Penalty Policy</h2>
        <p>
          All cancellation requests must be submitted by email to{' '}
          <strong>Booking@redrushadventureresort.com</strong> quoting your <strong>Booking Reference Number</strong>.
        </p>
        <p>
          Given below is the penalty amount in percentage of the booking fee based on when the request is made prior to the
          scheduled Check-In date:
        </p>
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-[#050A32] text-white text-left text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Cancellation Request Window (Prior to Check-In Date)</th>
                <th className="px-4 py-3 text-center">Penalty Charged</th>
                <th className="px-4 py-3 text-center">Eligible Refund</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              <tr>
                <td className="px-4 py-3 font-medium">1. Within 3 Days prior to Check-In date (0–3 days / Same-Day / No-Show)</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-[#F00018]">100%</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-slate-600">0%</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">2. Within 7 Days prior to Check-In date (4–7 days prior)</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-[#F00018]">75%</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-emerald-700">25%</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">3. Within 15 Days prior to Check-In date (8–15 days prior)</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-amber-700">50%</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-emerald-700">50%</td>
              </tr>
              <tr>
                <td className="px-4 py-3 font-medium">4. Within 999 Days prior to Check-In date (16–999 days prior)</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-slate-800">25%</td>
                <td className="px-4 py-3 text-center font-mono font-bold text-emerald-700">75%</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-xs text-slate-600">
          <strong>No-Show / Early Departure:</strong> Failure to arrive on the scheduled Check-In date or early departure after
          check-in attracts a <strong>100% penalty</strong> with no refund for unused nights or unavailed inclusions.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">3. Weather &amp; Safety Holds (Campsite &amp; Adventure Rides)</h2>
        <p>
          If severe weather (heavy rain, lightning, high winds) requires suspending outdoor tent zones (such as Tungabhadra) or
          specific adventure rides for guest safety, affected guests will be offered relocation/upgrade (subject to availability),
          a reschedule credit voucher, or a refund for the unavailed stay/activity.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">4. Refund Processing Method &amp; Timeline</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>All approved refunds are credited strictly back to the <strong>original mode of payment</strong> (UPI, Credit/Debit Card, or NetBanking) processed through Razorpay.</li>
          <li>Approved refunds are initiated within <strong>24–48 working hours</strong> and typically reflect in the guest&apos;s bank or card statement within <strong>5–7 business days</strong>.</li>
        </ul>
      </section>
    </PolicyLayout>
  );
}
