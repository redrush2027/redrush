# Red Rush Ventures — Website Go-Live, Legal Policies & Razorpay Onboarding Guide

**Prepared for:** RED RUSH VENTURES (*Red Rush Adventure Resort & Red Rush Adventure Park*)  
**GSTIN:** `36COBPK6401E1ZD`  
**Property Address:** Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana, India – 501121  
**Official Contact:** `+91 95584 87878` | `Booking@redrushadventureresort.com`

---

## Purpose of This Document

To launch the **Direct Booking Engine & Resort Management System** into live production and accept online payments (UPI, Credit/Debit Cards, NetBanking, Wallets) directly into your bank account, we need:
1. **Business & KYC Documents** (required by Razorpay & RBI payment aggregator norms)
2. **Approved Resort Policies** (Terms & Conditions, Cancellation & Refund Policy, Privacy Policy, Contact/Grievance details — mandatory on the website before Razorpay activates live settlements)
3. **Razorpay Account Setup & API Keys** (step-by-step guide included below)
4. **Domain, Email & Operational Master Data Sign-Off**

> **Note on Return / Shipping Policy:** Because Red Rush is a **hospitality & adventure resort** (not an e-commerce store selling physical products), a **Product Return Policy is NOT required**. Instead, Razorpay requires a clear **Cancellation, Rescheduling & Refund Policy** (with exact refund timelines in business days) plus a one-line **Booking Delivery Note** stating that booking confirmations/vouchers are delivered digitally via Email/SMS/WhatsApp immediately upon payment.

---

## Part 1: Business & KYC Documents Checklist (For Razorpay Activation)

Please keep scanned PDF/JPEG copies of the following documents ready for Razorpay KYC upload:

- [ ] **1. Business Registration Proof** (matching **RED RUSH VENTURES**):
  - *Partnership Firm:* Partnership Deed + Firm PAN Card
  - *Private Limited / LLP:* Certificate of Incorporation (COI) + Company PAN
  - *Sole Proprietorship:* GST Registration Certificate (`36COBPK6401E1ZD`) / Udyam / Trade License
- [ ] **2. GST Registration Certificate** (`36COBPK6401E1ZD`)
- [ ] **3. Authorized Signatory KYC:**
  - PAN Card of the Authorized Partner / Director / Proprietor
  - Aadhaar Card / Passport / Voter ID (front & back) of the Authorized Signatory
- [ ] **4. Business Bank Account Proof:**
  - Cancelled Cheque bearing the printed entity name **RED RUSH VENTURES** *(or latest 3-month bank statement stamped by the bank showing Account Number & IFSC)*
- [ ] **5. Brand & Property Assets (Share with Tech Team):**
  - High-resolution logos (PNG/SVG) for Red Rush Adventure Resort & Red Rush Adventure Park
  - High-resolution photos (3–5 per category) for each Room, Cottage, Villa, Glamping Tent, and Adventure Add-on
  - Authorized signature image/stamp (optional, for printed GST Tax Invoices)

---

## Part 2: Mandatory Website Legal Policies (Please Review & Approve)

RBI and Razorpay Compliance Teams manually verify the booking website before enabling live settlements. **All 4 policies below must be published in the website footer.**

We have drafted resort-specific templates below — please **confirm or edit the highlighted values** and reply with your approval:

### 1. Cancellation, Rescheduling & Refund Policy *(Most Important)*
Updated with Red Rush's penalty slabs (% of booking fee based on when the request is made):
- **Within 3 Days prior to Check-In date (0–3 days / No-Show):** **100% penalty charged** *(0% refund)*
- **Within 7 Days prior to Check-In date (4–7 days):** **75% penalty charged** *(25% refund)*
- **Within 15 Days prior to Check-In date (8–15 days):** **50% penalty charged** *(50% refund)*
- **Within 999 Days prior to Check-In date (16–999 days):** **25% penalty charged** *(75% refund)*
- **Peak Blackout Dates (New Year's Eve, Long Weekends, Public Holidays):** `[e.g., Non-refundable; rescheduling subject to management approval]`
- **Outdoor Glamping & Adventure Weather Safety Holds:** If severe weather/rain requires suspending outdoor tent zones or specific adventure rides for guest safety, guests are offered priority upgrade/relocation (subject to availability), a full date-reschedule credit voucher, or `[full/pro-rata]` refund of the affected activity/stay.
- **Refund Processing Timeline *(Mandatory for Razorpay)*:** Approved refunds are initiated within **24–48 hours** and credited back to the guest's **original mode of payment within 5–7 business days**.
- **Service Delivery / No-Shipping Clause:** *No physical goods are shipped. Booking confirmation vouchers and tax receipts are delivered digitally via screen confirmation, Email, and/or WhatsApp/SMS immediately upon successful payment verification.*

### 2. Resort Terms & Conditions
Please confirm your house rules:
- **Standard Check-In Time:** `[e.g., 01:00 PM / 02:00 PM]` | **Standard Check-Out Time:** `[e.g., 11:00 AM]`
- **Mandatory Government ID:** Every adult guest must present a valid Government Photo ID (Aadhaar, Passport, Driving License, Voter ID) at check-in *(PAN Card is not accepted as address/stay ID)*. Foreign nationals must present a valid Passport & Indian Visa for mandatory **Form-C** compliance.
- **Booking Advance & Balance Settlement:** `[e.g., 30% / 50% / 100%]` advance is collected online to confirm a reservation; any remaining balance + incidental food/activity folio charges must be settled prior to check-out.
- **Extra Adult / Child Policy:**
  - Children below `[e.g., 5 years]`: Complimentary stay without extra bed
  - Children `[e.g., 6–12 years]`: `₹[____]` per night
  - Extra Adult (`12+ years`): `₹[____]` per night with extra mattress
- **Adventure Activities & Liability Waiver:** Participation in adventure park activities, kayaking, ziplining, or campfire experiences requires signing the digital safety waiver and strictly following instructor safety gear guidelines. Guests under the influence of alcohol/substances are not permitted on adventure rides.
- **Property Rules:** Policy on outside food/alcohol, pet friendliness (`Allowed / Not Allowed`), quiet hours (`e.g., after 10:30 PM`), and guest liability for damage to rooms, tents, or resort equipment.

### 3. Privacy Policy
- Explains what guest information is collected (Name, Mobile, Email, Govt ID for statutory hospitality check-in records, and stay preferences).
- States clearly that **online payments are processed via PCI-DSS compliant Razorpay** and Red Rush Ventures never stores credit/debit card numbers, CVV, or UPI PINs on its servers.
- Includes opt-out instructions for promotional WhatsApp/email messages.

### 4. Contact Us & Grievance Details *(Must match GST/KYC exactly)*
Please verify these exact details for the Contact footer:
- **Legal Entity Name:** RED RUSH VENTURES
- **Trade Name:** Red Rush Adventure Resort / Red Rush Adventure Park
- **GSTIN:** `36COBPK6401E1ZD`
- **Registered & Resort Address:** Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana – 501121
- **Reservation & Support Phone:** `+91 95584 87878`
- **Official Support Email:** `Booking@redrushadventureresort.com`
- **Operating / Support Hours:** `[e.g., 9:00 AM – 8:00 PM IST, Monday to Sunday]`

---

## Part 3: Step-by-Step Guide to Set Up Razorpay & Share API Keys

Follow these steps to create your Razorpay Merchant Account and generate the credentials needed for the website:

### Step 1: Create Your Razorpay Account
1. Visit **[https://dashboard.razorpay.com/signup](https://dashboard.razorpay.com/signup)**
2. Sign up using your official resort email (**`Booking@redrushadventureresort.com`**) and authorized mobile number.
3. Select Business Type (e.g., *Partnership / Proprietorship / Pvt Ltd*) matching **RED RUSH VENTURES**.

### Step 2: Complete KYC & Bank Verification
1. On your Razorpay Dashboard home screen, click **Activate Account / Complete KYC**.
2. Under **Business Category**, select:
   - **Category:** `Hospitality` (or `Travel and Hospitality`)
   - **Sub-category:** `Hotels, Resorts, and Lodges`
3. Enter your **Business PAN**, **GSTIN (`36COBPK6401E1ZD`)**, Registered Address, and **RED RUSH VENTURES** Current Account details (Account Number + IFSC).
4. Upload the documents from **Part 1** above.
5. **Important — Website URL Verification:** Before submitting the website URL section, let our tech team publish the live booking domain (e.g. `https://book.redrushadventureresort.com`) with your approved **Part 2 policy pages**. Paste that live URL into Razorpay's *Website / App Details* field and submit KYC. *(Razorpay typically approves KYC within 2–4 business days.)*

### Step 3: Recommended — Invite Developer Access (Safest Method)
Instead of copying secret keys over chat, you can grant limited developer access:
1. In Razorpay Dashboard, go to **Account & Settings** (bottom-left gear icon) → **Team Management** → **Invite New Member**.
2. Enter your developer's email address and select the **`Developer`** role *(gives technical access to API Keys & Webhooks only — cannot initiate payouts or change bank accounts)*.

### Step 4: How to Generate `Key ID` (API Key) & `Key Secret` (Security Key)
*(Note: Razorpay has two modes in the top-left dropdown — **Test Mode** and **Live Mode**. You can generate **Test Mode** keys right away before KYC finishes, and **Live Mode** keys once KYC is approved.)*

1. Select **Test Mode** (or **Live Mode** once KYC is approved) at the top-left of the Razorpay Dashboard.
2. Go to **Account & Settings** → **Website and app settings** → **API Keys**.
3. Click **Generate Key** (or **Generate Live Key**).
4. Razorpay will display two values:
   - **`Key ID`** *(looks like `rzp_test_xxxxxxxxxxxx` or `rzp_live_xxxxxxxxxxxx`)*
   - **`Key Secret`** *(your private security key — **shown only once!**)*
5. Click **Download Key Details** immediately and save the file securely.

### Step 5: Configure Webhook & `Webhook Secret`
Webhooks ensure that even if a guest closes their browser tab right after paying on UPI/GPay/PhonePe, the resort system still receives instant payment confirmation from Razorpay:
1. Go to **Account & Settings** → **Website and app settings** → **Webhooks**.
2. Click **+ Add New Webhook**:
   - **Webhook URL:** `https://api.<your-live-domain>/api/v1/public/booking/webhooks/razorpay` *(our team will confirm the exact final API domain)*
   - **Secret:** Create a strong password/secret phrase (e.g. a 24+ character random string) — save this as your **`Webhook Secret`**.
   - **Alert Email:** `Booking@redrushadventureresort.com`
   - **Active Events (Tick these 4 checkboxes):**
     - [x] `payment.captured`
     - [x] `payment.failed`
     - [x] `order.paid`
     - [x] `refund.processed`
3. Click **Create Webhook**.

### Step 6: Share Credentials Securely
> **Security Note:** Never send Live `Key Secret` or `Webhook Secret` in plain group WhatsApp chats. Share them via a one-time encrypted link (1Password / Bitwarden Send / Privnote) or invite the tech lead as a `Developer` in Step 3.

| Credential Name | Example Format | Where Used |
| :--- | :--- | :--- |
| **Razorpay Key ID** | `rzp_live_xxxxxxxxxxxxxx` | Public checkout & backend order creation |
| **Razorpay Key Secret** | `xxxxxxxxxxxxxxxxxxxxxxxx` | Server-side order & payment signature verification |
| **Razorpay Webhook Secret** | `your-webhook-secret-phrase` | Verifying instant UPI/Card webhook callbacks |

---

## Part 4: Additional Go-Live Details Needed from Client

To launch smoothly across all modules, please also share/confirm:

1. **Domain & DNS Access (`redrushadventureresort.com`):**
   - Registrar login or DNS manager access (GoDaddy / Cloudflare / Namecheap / Hostinger) so we can map:
     - `book.redrushadventureresort.com` → Direct Guest Booking Engine
     - `os.redrushadventureresort.com` (or `app`) → Staff PMS / POS / Kitchen Portal
     - `api.redrushadventureresort.com` → Secure HTTPS API & Razorpay Webhooks
2. **Official Email (SMTP) for Automated Booking Vouchers:**
   - Email provider for `Booking@redrushadventureresort.com` (Google Workspace / Zoho / Microsoft 365 / cPanel) so we can configure authenticated SMTP or SPF/DKIM records for automated booking confirmations & GST invoices.
3. **WhatsApp Business Cloud API *(Optional — Highly Recommended)*:**
   - Meta Business Manager access + dedicated WhatsApp phone number to send automated booking confirmations, digital location pins, and Express Pre-Check-in links on WhatsApp.
4. **Final Operational Tariff & Inventory Sign-Off:**
   - Exact count & numbering of active Rooms, Cottages, Villas, and Glamping Tents
   - Final Weekday vs. Weekend tariffs & optional Camping/Adventure Add-on prices (Bonfire, BBQ, Kayaking, Zipline, etc.)
   - Advance payment percentage to collect online (`30%`, `50%`, or `100%`)
   - Staff list (Names, Emails/Mobiles, and Roles: *Owner, Manager, Receptionist, Housekeeping, POS Cashier, Kitchen Staff*) so we can create individual secure logins.
