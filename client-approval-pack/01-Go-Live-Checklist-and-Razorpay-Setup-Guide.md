# Red Rush Ventures — Website Go-Live Checklist & Razorpay Setup Guide

**Client Legal Entity:** RED RUSH VENTURES  
**Properties Covered:** Red Rush Adventure Resort (`RRAR`) & Red Rush Adventure Park (`RRAP`)  
**GSTIN:** `36COBPK6401E1ZD`  
**Address:** Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana, India – 501121  
**Official Contact:** `+91 95584 87878` | `Booking@redrushadventureresort.com`

---

## How to Use This Folder

This folder contains **everything needed from Red Rush Ventures** before we publish the live Direct Booking Website and activate online payments (UPI, Cards, NetBanking):

1. **`01-Go-Live-Checklist-and-Razorpay-Setup-Guide`** *(this file)* — Documents needed + step-by-step instructions to apply on Razorpay and share your API Keys.
2. **`02-Terms-and-Conditions-DRAFT`** — Word-for-word draft of your website's Terms & Conditions page.
3. **`03-Cancellation-Rescheduling-and-Refund-Policy-DRAFT`** — Word-for-word draft of your Cancellation, Weather-Hold & Refund Policy *(replaces E-commerce "Return/Shipping" policies for resorts)*.
4. **`04-Privacy-Policy-DRAFT`** — Word-for-word draft of your DPDP-compliant Guest Privacy Policy.
5. **`05-Contact-Us-and-Grievance-Redressal-DRAFT`** — Word-for-word draft of your Contact Us & Grievance Officer page (mandatory for Razorpay KYC).

> **Action Required from Red Rush Management:**  
> Please review files **`02` through `05`**, edit or confirm any bracketed **`[CLIENT TO CONFIRM: ...]`** items, and send back your approval. Nothing will be published on the live website until you approve these policy pages.

---

## Section A: KYC & Business Documents Required (Keep Ready for Razorpay Upload)

- [ ] **1. Business Entity Proof** (in the name of **RED RUSH VENTURES**):
  - *Partnership Firm:* Partnership Deed + Firm PAN Card
  - *Private Limited / LLP:* Certificate of Incorporation + Company PAN
  - *Sole Proprietorship:* GST Registration Certificate (`36COBPK6401E1ZD`) / Trade License / Udyam Certificate
- [ ] **2. GST Registration Certificate** (`36COBPK6401E1ZD`)
- [ ] **3. Authorized Signatory ID & PAN:**
  - Personal PAN Card of the Authorized Partner / Director / Proprietor
  - Aadhaar Card / Passport / Voter ID (front & back) of the Authorized Signatory
- [ ] **4. Business Bank Account Proof:**
  - Cancelled Cheque with **RED RUSH VENTURES** printed on it *(or latest 3-month bank statement stamped by the bank showing Account Number & IFSC)*
- [ ] **5. Property & Brand Assets (Share with Tech Team):**
  - High-resolution logos (PNG/SVG) for Red Rush Adventure Resort & Red Rush Adventure Park
  - 3–5 high-resolution photos per Room, Cottage, Villa, Glamping Tent, and Adventure Activity
  - Final Weekday & Weekend Tariff Sheet + Add-on Pricing (Bonfire, BBQ, Kayaking, Ziplining, ATV, etc.)

---

## Section B: Step-by-Step Guide to Apply on Razorpay & Get API Keys

### Step 1: Register Your Razorpay Merchant Account
1. Go to **[https://dashboard.razorpay.com/signup](https://dashboard.razorpay.com/signup)**
2. Sign up using your official business email (**`Booking@redrushadventureresort.com`**) and authorized mobile number.
3. Select your exact Business Type matching **RED RUSH VENTURES**.

### Step 2: Complete KYC Activation
1. On the Razorpay Dashboard home screen, click **Activate Account / Complete KYC**.
2. Select Business Category:
   - **Category:** `Hospitality` *(or `Travel and Hospitality`)*
   - **Sub-Category:** `Hotels, Resorts, and Lodges`
3. Fill in Business PAN, **GSTIN (`36COBPK6401E1ZD`)**, Registered Address, and **RED RUSH VENTURES** Current Bank Account + IFSC.
4. Upload the KYC documents listed in **Section A**.
5. **Website Verification Timing:** Once you approve files `02`–`05` in this folder, our team will publish them on your live booking domain (e.g., `https://book.redrushadventureresort.com`). Enter that live URL under *Website / App Details* in Razorpay KYC so Razorpay's compliance reviewer sees all 4 policy links live in the footer. *(Approval typically takes 2–4 business days.)*

### Step 3: Invite Your Developer *(Recommended & Safest)*
Instead of sending secret keys over chat, you can grant restricted technical access:
1. Open Razorpay Dashboard → **Account & Settings** (left sidebar) → **Team Management** → **Invite New Member**.
2. Enter your developer's email and select the **`Developer`** role *(allows configuring API Keys & Webhooks only; cannot touch payouts, settlements, or bank details)*.

### Step 4: Generate `Key ID` (API Key) & `Key Secret` (Security Key)
*(You can generate **Test Mode** keys immediately today for testing, and **Live Mode** keys as soon as KYC is approved.)*

1. At the top-left of Razorpay Dashboard, choose **Test Mode** (or **Live Mode** after KYC approval).
2. Navigate to **Account & Settings** → **Website and app settings** → **API Keys**.
3. Click **Generate Key** (or **Generate Live Key**).
4. Copy and click **Download Key Details** immediately:
   - **`Key ID`** *(starts with `rzp_test_...` or `rzp_live_...`)*
   - **`Key Secret`** *(security key — **displayed only once!**)*

### Step 5: Create Webhook & `Webhook Secret`
Webhooks ensure bookings are automatically confirmed even if a guest closes their phone browser immediately after completing a UPI payment:
1. Navigate to **Account & Settings** → **Website and app settings** → **Webhooks**.
2. Click **+ Add New Webhook** and fill in:
   - **Webhook URL:** `https://api.redrushadventureresort.com/api/v1/public/booking/webhooks/razorpay` *(our team will confirm the exact final API URL)*
   - **Secret:** Enter a strong secret passphrase (20+ characters) and note it down as your **`Webhook Secret`**.
   - **Alert Email:** `Booking@redrushadventureresort.com`
   - **Active Events (select all 4):**
     - [x] `payment.captured`
     - [x] `payment.failed`
     - [x] `order.paid`
     - [x] `refund.processed`
3. Click **Create Webhook**.

### Summary of Razorpay Keys to Share Securely
> **Security Reminder:** Never paste Live `Key Secret` in a group WhatsApp chat. Use Step 3 (`Developer` role invite) or send via a one-time encrypted link.

| Key Name | Format | Purpose |
| :--- | :--- | :--- |
| **Razorpay Key ID** | `rzp_live_xxxxxxxxxxxxxx` | Opens the Red Rush payment checkout modal |
| **Razorpay Key Secret** | `xxxxxxxxxxxxxxxxxxxxxxxx` | Server-side order creation & payment verification |
| **Razorpay Webhook Secret** | `your-webhook-secret` | Verifies instant payment & refund callbacks |

---

## Section C: Other Go-Live Access Needed

- [ ] **Domain DNS Access (`redrushadventureresort.com`):** Domain registrar login or Cloudflare/DNS access to connect `book.redrushadventureresort.com`, `app.redrushadventureresort.com`, and `api.redrushadventureresort.com`.
- [ ] **Official Email SMTP (`Booking@redrushadventureresort.com`):** SMTP / Google Workspace / Zoho app credentials so automated booking vouchers & GST invoices are emailed from your official address.
- [ ] **WhatsApp Business API *(Optional)*:** Meta Business Manager verification if automated WhatsApp confirmations and pre-check-in links are desired.
- [ ] **Staff Roster for Login Creation:** Names, mobile numbers, emails, and assigned roles (*Owner, Manager, Front Desk Reception, Housekeeping, POS Cashier, Kitchen Staff*).
