'use client';

import React from 'react';
import { PolicyLayout } from '@/components/PolicyLayout';

export default function TermsPage() {
  return (
    <PolicyLayout title="Terms & Conditions">
      <p>
        Welcome to <strong>Red Rush Adventure Resort</strong> and <strong>Red Rush Adventure Park</strong>, owned and operated by{' '}
        <strong>RED RUSH VENTURES</strong> (GSTIN: <code>36COBPK6401E1ZD</code>), located at Sy No 97, Sarpanpally Lake Road,
        Vikarabad, Telangana, India – 501121. By accessing our website, making an online reservation, or checking into our
        properties, you agree to these Terms &amp; Conditions.
      </p>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">1. Reservations, Pricing &amp; Payment Terms</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>All tariffs and activity prices are displayed in <strong>Indian Rupees (INR)</strong> and are subject to applicable GST as per Government of India hospitality tax slabs.</li>
          <li>Online reservations require advance or full payment via our authorized payment gateway (<strong>Razorpay</strong>) to confirm the booking.</li>
          <li>Any remaining stay balance and incidental charges (restaurant/bistro dining, room service, campfire/BBQ add-ons, or adventure park tickets posted to your folio) must be settled prior to check-out.</li>
          <li><strong>Digital Booking Voucher:</strong> No physical goods are shipped. Booking confirmations and payment receipts are delivered electronically on screen and via registered Email / Mobile / WhatsApp immediately upon payment verification.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">2. Check-In, Check-Out &amp; Mandatory Government ID</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li><strong>Red Rush Adventure Resort:</strong> Standard Check-In <strong>02:00 PM IST</strong> | Standard Check-Out <strong>11:00 AM IST</strong>.</li>
          <li><strong>Red Rush Adventure Park:</strong> Operating Hours <strong>09:00 AM – 06:00 PM IST</strong>.</li>
          <li>Every adult guest (18+ years) must present a valid original Government photo &amp; address ID (<strong>Aadhaar Card, Passport, Driving License, or Voter ID</strong>). PAN Cards are not accepted as valid stay ID.</li>
          <li>Foreign nationals / NRI guests must present a valid original Passport and Indian Visa / OCI Card for mandatory <strong>FRRO Form-C</strong> reporting.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">3. Occupancy, Extra Guests &amp; Child Policy</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Maximum occupancy per accommodation category (Ganga, Godavari, Krishna, Yamuna, Sindhu, Brahmaputra, Narmada, Kaveri, and Tungabhadra) is enforced as specified at booking.</li>
          <li>Unregistered visitors are not permitted inside accommodation zones after 08:00 PM IST.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">4. Adventure Activities, Glamping &amp; Safety Waiver</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>All participants (or legal guardians for minors under 18) must complete the <strong>Red Rush Adventure Liability &amp; Safety Waiver</strong> during Express Pre-Check-in or at the Activity Counter prior to participating in zip-lining, ATV trails, kayaking, ropes courses, archery, or lakeside camping.</li>
          <li>Guests must follow instructor safety instructions and wear supplied harnesses, helmets, and life jackets at all times.</li>
          <li>Guests under the influence of alcohol or intoxicating substances are strictly prohibited from participating in adventure or water activities without refund.</li>
          <li>Outdoor glamping tents and rides may be placed under a <strong>Weather Safety Hold</strong> during heavy rain, lightning, or high winds in accordance with our Cancellation &amp; Refund Policy.</li>
        </ul>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-bold text-[#050A32]">5. Property Rules &amp; Governing Law</h2>
        <ul className="list-disc pl-5 space-y-1.5">
          <li>Quiet hours begin at 10:30 PM IST to preserve the natural lakeside environment at Sarpanpally Lake.</li>
          <li>Primary registered guests are financially liable for any damage to rooms, cottages, container cabins, tents, or adventure gear caused by their group.</li>
          <li>These Terms are governed by the laws of India, subject to the jurisdiction of competent courts in Telangana.</li>
        </ul>
      </section>
    </PolicyLayout>
  );
}
