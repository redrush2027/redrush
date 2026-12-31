'use client';

import React from 'react';
import { PolicyLayout } from '@/components/PolicyLayout';

export default function PrivacyPolicyPage() {
  return (
    <PolicyLayout title="Privacy Policy">
      <p>
        <strong>RED RUSH VENTURES</strong> respects your privacy and handles personal data in accordance with the Information
        Technology Act, 2000 and the Digital Personal Data Protection (DPDP) Act, 2023 of India.
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">1. Information We Collect</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Contact &amp; booking details (name, mobile number, email, GSTIN for corporate invoices, stay dates, preferences).</li>
          <li>Statutory check-in identity details (Government photo ID, and Passport/Visa details for foreign nationals under FRRO Form-C).</li>
          <li>Adventure safety waiver signatures and emergency contact details.</li>
          <li>Payment reference metadata returned by our payment gateway (Razorpay).</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">2. Payment Security (PCI-DSS Compliant)</h2>
        <p>
          Online payments are processed directly via <strong>Razorpay</strong>, an RBI-authorized, PCI-DSS Level 1 compliant
          payment aggregator. <strong>Red Rush Ventures never collects or stores Credit/Debit Card numbers, CVV, NetBanking
          passwords, or UPI PINs</strong> on its servers.
        </p>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">3. How We Use &amp; Protect Your Data</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>To confirm reservations, send digital booking vouchers and GST invoices, and provide check-in/safety updates.</li>
          <li>To comply with statutory GST, Telangana Police, and Bureau of Immigration (Form-C) regulations.</li>
          <li>We never sell or rent guest personal data to third parties.</li>
          <li>Promotional messages are sent only with opt-in consent, and guests may opt out at any time by replying <code>STOP</code> or emailing <strong>Booking@redrushadventureresort.com</strong>.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">4. Privacy &amp; Data Requests</h2>
        <p>
          For data access, correction, or privacy inquiries, contact <strong>RED RUSH VENTURES</strong> at{' '}
          <strong>Booking@redrushadventureresort.com</strong> or <strong>+91 95584 87878</strong>.
        </p>
      </section>
    </PolicyLayout>
  );
}
