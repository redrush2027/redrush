import { Injectable, OnModuleInit, Logger } from '@nestjs/common';
import { DatabaseService } from './database.service';
import { hashPassword } from './crypto.util';
import { SYSTEM_ROLES, PERMISSION_ACTIONS } from '@rentcot/shared';
import * as crypto from 'crypto';

const MODULES = [
  'dashboard',
  'properties',
  'pms',
  'pos',
  'kot',
  'inventory',
  'crm',
  'hrms',
  'reports',
  'communications',
  'settings',
  'users',
  'audit',
];

@Injectable()
export class SeedService implements OnModuleInit {
  private readonly logger = new Logger(SeedService.name);

  constructor(private readonly db: DatabaseService) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.db.onModuleInit();
      await this.seedIfEmpty();
    } catch (err: any) {
      this.logger.error(`Seed initialization skipped due to database error: ${err?.message || err}`);
      if (!process.env.VERCEL) {
        throw err;
      }
    }
  }

  async seedIfEmpty(): Promise<void> {
    const existing = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM organizations WHERE slug = 'red-rush-ventures'`,
    );
    if (existing) {
      if (!process.env.VERCEL) {
        await this.ensureOperationalStaffLogins(existing.id);
      }
      this.logger.log('RED RUSH VENTURES organization already seeded.');
      return;
    }

    this.logger.log('Seeding Rentcot Resort OS initial tenant: RED RUSH VENTURES...');

    // 1. Seed global permissions
    const permIds = new Map<string, string>();
    for (const mod of MODULES) {
      for (const act of PERMISSION_ACTIONS) {
        const code = `${mod}:${act}`;
        const row = await this.db.queryOne<{ id: string }>(
          `INSERT INTO permissions (module, action, code, description)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (code) DO UPDATE SET description = EXCLUDED.description
           RETURNING id`,
          [mod, act, code, `${act} access for ${mod}`],
        );
        if (row) permIds.set(code, row.id);
      }
    }

    // 2. Seed Organization: RED RUSH VENTURES
    const org = await this.db.queryOne<{ id: string }>(
      `INSERT INTO organizations (name, slug, gstin, email, phone, address, logo_url, theme_config)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       RETURNING id`,
      [
        'RED RUSH VENTURES',
        'red-rush-ventures',
        '36COBPK6401E1ZD',
        'Booking@redrushadventureresort.com',
        '+91 95584 87878',
        'Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana, India – 501121',
        '/brands/red-rush/red-rush-original.png',
        JSON.stringify({
          brandName: 'Red Rush Ventures',
          primaryColor: '#050A32',
          accentColor: '#F00018',
          surfaceColor: '#FFFFFF',
          canvasColor: '#F5F6FA',
          logoUrl: '/brands/red-rush/red-rush-original.png',
        }),
      ],
    );
    const orgId = org!.id;

    // 3. Seed 13 Roles
    const roleIds = new Map<string, string>();
    const roleLabels: Record<string, string> = {
      super_admin: 'Rentcot Super Admin',
      org_owner: 'Organization Owner',
      property_manager: 'Property Manager',
      front_office_manager: 'Front Office Manager',
      receptionist: 'Receptionist',
      restaurant_manager: 'Restaurant Manager',
      cashier: 'Cashier',
      kitchen_staff: 'Kitchen Staff',
      inventory_manager: 'Inventory Manager',
      hr_manager: 'HR Manager',
      employee: 'Employee',
      accountant: 'Accountant',
      management_viewer: 'Management Viewer',
    };

    for (const slug of SYSTEM_ROLES) {
      const r = await this.db.queryOne<{ id: string }>(
        `INSERT INTO roles (organization_id, name, slug, is_system)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id`,
        [orgId, roleLabels[slug] || slug, slug],
      );
      roleIds.set(slug, r!.id);
    }

    // Grant permissions to roles
    const grantRolePerms = async (slug: string, codes: string[]) => {
      const roleId = roleIds.get(slug);
      if (!roleId) return;
      for (const code of codes) {
        const pid = permIds.get(code);
        if (pid) {
          await this.db.query(
            `INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [roleId, pid],
          );
        }
      }
    };

    const allCodes = Array.from(permIds.keys());
    await grantRolePerms('super_admin', allCodes);
    await grantRolePerms('org_owner', allCodes);
    await grantRolePerms('property_manager', allCodes.filter((c) => !c.startsWith('users:delete')));
    await grantRolePerms('front_office_manager', [
      'dashboard:view', 'pms:view', 'pms:create', 'pms:edit', 'pms:approve',
      'crm:view', 'crm:create', 'crm:edit', 'pos:view', 'pos:create', 'reports:view',
    ]);
    await grantRolePerms('receptionist', [
      'dashboard:view', 'pms:view', 'pms:create', 'pms:edit', 'crm:view', 'crm:create', 'pos:view', 'pos:create',
    ]);
    await grantRolePerms('restaurant_manager', [
      'dashboard:view', 'pos:view', 'pos:create', 'pos:edit', 'pos:refund', 'kot:view', 'kot:edit', 'inventory:view', 'reports:view',
    ]);
    await grantRolePerms('cashier', [
      'dashboard:view', 'dashboard:financial_visibility',
      'pms:view', 'pms:edit',
      'pos:view', 'pos:create', 'pos:edit', 'pos:refund',
      'kot:view',
      'reports:view', 'reports:export', 'reports:financial_visibility',
    ]);
    await grantRolePerms('kitchen_staff', ['kot:view', 'kot:edit']);
    await grantRolePerms('inventory_manager', [
      'dashboard:view', 'inventory:view', 'inventory:create', 'inventory:edit', 'inventory:approve', 'reports:view',
    ]);
    await grantRolePerms('hr_manager', [
      'dashboard:view', 'hrms:view', 'hrms:create', 'hrms:edit', 'hrms:approve', 'reports:view',
    ]);
    await grantRolePerms('accountant', [
      'dashboard:view', 'dashboard:financial_visibility', 'pms:view', 'pos:view', 'pos:refund',
      'reports:view', 'reports:export', 'reports:financial_visibility',
    ]);
    await grantRolePerms('management_viewer', [
      'dashboard:view', 'dashboard:financial_visibility', 'pms:view', 'pos:view', 'inventory:view',
      'crm:view', 'hrms:view', 'reports:view', 'reports:export',
    ]);

    // 4. Seed Two Initial Properties under RED RUSH VENTURES
    const commonAddress = 'Sy No 97, Sarpanpally Lake Road, Vikarabad, Telangana, India – 501121';
    const resortProp = await this.db.queryOne<{ id: string }>(
      `INSERT INTO properties
       (organization_id, name, code, property_type, description, logo_url, address, city, state, postal_code, phone, email, gstin, checkin_time, checkout_time, invoice_prefix, theme_config)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)
       RETURNING id`,
      [
        orgId,
        'Red Rush Adventure Resort',
        'RRAR',
        'resort',
        'Luxury lakeside cottages, glamping tents, villas, fine dining bistro, and curated nature retreats at Sarpanpally Lake.',
        '/brands/red-rush/red-rush-original.png',
        commonAddress,
        'Vikarabad',
        'Telangana',
        '501121',
        '+91 95584 87878',
        'Booking@redrushadventureresort.com',
        '36COBPK6401E1ZD',
        '14:00',
        '11:00',
        'RRAR',
        JSON.stringify({
          primaryColor: '#050A32',
          accentColor: '#F00018',
          logoUrl: '/brands/red-rush/red-rush-original.png',
        }),
      ],
    );
    const parkProp = await this.db.queryOne<{ id: string }>(
      `INSERT INTO properties
       (organization_id, name, code, property_type, description, logo_url, address, city, state, postal_code, phone, email, gstin, checkin_time, checkout_time, invoice_prefix, theme_config)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb)
       RETURNING id`,
      [
        orgId,
        'Red Rush Adventure Park',
        'RRAP',
        'adventure_park',
        'High-adrenaline zip-lining, ATV quad trails, kayaking, archery, ropes courses, and day-outing adventure packages.',
        '/brands/red-rush/red-rush-original.png',
        commonAddress,
        'Vikarabad',
        'Telangana',
        '501121',
        '+91 95584 87878',
        'Booking@redrushadventureresort.com',
        '36COBPK6401E1ZD',
        '09:00',
        '18:00',
        'RRAP',
        JSON.stringify({
          primaryColor: '#050A32',
          accentColor: '#F00018',
          logoUrl: '/brands/red-rush/red-rush-original.png',
        }),
      ],
    );

    const resortId = resortProp!.id;
    const parkId = parkProp!.id;

    // 5. Seed Initial Users (Super Admin, Org Owner, Resort-Only Receptionist for RBAC testing)
    const createSeedUser = async (
      email: string,
      password: string,
      fullName: string,
      roleSlug: string,
      isSuperAdmin: boolean,
      accessAll: boolean,
      propertyId: string | null,
    ) => {
      const u = await this.db.queryOne<{ id: string }>(
        `INSERT INTO users (organization_id, email, password_hash, is_super_admin)
         VALUES ($1, $2, $3, $4) RETURNING id`,
        [orgId, email, hashPassword(password), isSuperAdmin],
      );
      await this.db.query(
        `INSERT INTO user_profiles (user_id, full_name, phone, last_property_id)
         VALUES ($1, $2, $3, $4)`,
        [u!.id, fullName, '+91 95584 87878', propertyId || resortId],
      );
      await this.db.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`,
        [u!.id, roleIds.get(roleSlug)],
      );
      await this.db.query(
        `INSERT INTO user_property_access (user_id, property_id, access_all_properties)
         VALUES ($1, $2, $3)`,
        [u!.id, accessAll ? null : propertyId, accessAll],
      );
      return u!.id;
    };

    const ownerId = await createSeedUser(
      'owner@redrushadventureresort.com',
      'RedRush@2026!',
      'Red Rush Operations Director',
      'org_owner',
      false,
      true,
      null,
    );
    await createSeedUser(
      'admin@rentcot.com',
      'Rentcot@2026!',
      'Rentcot Platform Super Admin',
      'super_admin',
      true,
      true,
      null,
    );
    await createSeedUser(
      'frontdesk@redrushadventureresort.com',
      'FrontDesk@2026!',
      'Ananya Sharma (Resort Front Desk)',
      'receptionist',
      false,
      false,
      resortId,
    );

    // 6. Seed Room Categories & Accommodations (Resort + Park Day Cabanas)
    const catLakeside = await this.db.queryOne<{ id: string }>(
      `INSERT INTO room_categories
       (organization_id, property_id, name, code, accommodation_type, base_price, seasonal_price, max_adults, max_children, tax_rate_percent, amenities, description)
       VALUES ($1,$2,'Lakeside Luxury Cottage','LLC','cottage',8500.00,10500.00,3,2,12.00,$3::jsonb,'Private lakefront deck, king bed, rain shower, mini-bar & morning kayak access.')
       RETURNING id`,
      [orgId, resortId, JSON.stringify(['Lake View', 'Private Deck', 'AC', 'Wi-Fi', 'Breakfast Included'])],
    );
    const catVilla = await this.db.queryOne<{ id: string }>(
      `INSERT INTO room_categories
       (organization_id, property_id, name, code, accommodation_type, base_price, seasonal_price, max_adults, max_children, tax_rate_percent, amenities, description)
       VALUES ($1,$2,'Signature Pool Villa','SPV','villa',14500.00,17500.00,4,2,18.00,$3::jsonb,'Private plunge pool, living lounge, outdoor dining gazebo & butler service.')
       RETURNING id`,
      [orgId, resortId, JSON.stringify(['Private Pool', 'Living Lounge', 'AC', 'Wi-Fi', 'Butler Service'])],
    );
    const catTent = await this.db.queryOne<{ id: string }>(
      `INSERT INTO room_categories
       (organization_id, property_id, name, code, accommodation_type, base_price, seasonal_price, max_adults, max_children, tax_rate_percent, amenities, description)
       VALUES ($1,$2,'Forest Glamping Tent','FGT','tent',5500.00,6800.00,2,2,12.00,$3::jsonb,'Air-conditioned luxury safari tent with en-suite bath and bonfire patio.')
       RETURNING id`,
      [orgId, resortId, JSON.stringify(['Forest View', 'Bonfire Patio', 'AC', 'En-suite Bath'])],
    );
    const catParkCabana = await this.db.queryOne<{ id: string }>(
      `INSERT INTO room_categories
       (organization_id, property_id, name, code, accommodation_type, base_price, seasonal_price, max_adults, max_children, tax_rate_percent, amenities, description)
       VALUES ($1,$2,'Adventure Day Cabana','ADC','cottage',3500.00,4200.00,6,4,12.00,$3::jsonb,'Private shaded day-use cabana near the zip-line & ATV arena with lockers and refreshments.')
       RETURNING id`,
      [orgId, parkId, JSON.stringify(['Private Lockers', 'Fan & Cooler', 'Activity Priority Pass', 'Refreshments'])],
    );

    // Seed Rooms
    const roomIds: Record<string, string> = {};
    const roomsData = [
      { prop: resortId, cat: catLakeside!.id, num: 'LC-101', name: 'Lakeside Cottage 101', op: 'occupied', hk: 'clean' },
      { prop: resortId, cat: catLakeside!.id, num: 'LC-102', name: 'Lakeside Cottage 102', op: 'available', hk: 'clean' },
      { prop: resortId, cat: catLakeside!.id, num: 'LC-103', name: 'Lakeside Cottage 103', op: 'available', hk: 'dirty' },
      { prop: resortId, cat: catVilla!.id, num: 'PV-201', name: 'Pool Villa 201', op: 'occupied', hk: 'inspected' },
      { prop: resortId, cat: catVilla!.id, num: 'PV-202', name: 'Pool Villa 202', op: 'available', hk: 'clean' },
      { prop: resortId, cat: catTent!.id, num: 'GT-301', name: 'Glamping Tent 301', op: 'available', hk: 'clean' },
      { prop: resortId, cat: catTent!.id, num: 'GT-302', name: 'Glamping Tent 302', op: 'available', hk: 'cleaning_assigned' },
      { prop: parkId, cat: catParkCabana!.id, num: 'CB-01', name: 'Adventure Cabana 01', op: 'available', hk: 'clean' },
      { prop: parkId, cat: catParkCabana!.id, num: 'CB-02', name: 'Adventure Cabana 02', op: 'available', hk: 'clean' },
    ];
    for (const r of roomsData) {
      const row = await this.db.queryOne<{ id: string }>(
        `INSERT INTO rooms (organization_id, property_id, category_id, room_number, name, operational_status, housekeeping_status)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [orgId, r.prop, r.cat, r.num, r.name, r.op, r.hk],
      );
      roomIds[r.num] = row!.id;
    }

    // Seed Rate Plans & Effective-Date Rates
    const rpStd = await this.db.queryOne<{ id: string }>(
      `INSERT INTO rate_plans (organization_id, property_id, name, plan_type, meal_plan)
       VALUES ($1,$2,'Standard CP (Breakfast Included)','standard','CP') RETURNING id`,
      [orgId, resortId],
    );
    await this.db.query(
      `INSERT INTO room_rates (organization_id, property_id, category_id, rate_plan_id, name, start_date, end_date, weekday_price, weekend_price, priority)
       VALUES
       ($1,$2,$3,$4,'Peak Season Lakeside','2026-01-01','2027-12-31',8500.00,10500.00,10),
       ($1,$2,$5,$4,'Peak Season Pool Villa','2026-01-01','2027-12-31',14500.00,17500.00,10),
       ($1,$2,$6,$4,'Peak Season Glamping','2026-01-01','2027-12-31',5500.00,6800.00,10)`,
      [orgId, resortId, catLakeside!.id, rpStd!.id, catVilla!.id, catTent!.id],
    );

    // 7. Seed Departments, Employees & Shifts
    const deptNames = ['Front Office', 'Housekeeping', 'Restaurant', 'Kitchen', 'Inventory', 'Maintenance', 'Management', 'Administration'];
    const deptIds: Record<string, string> = {};
    for (const dn of deptNames) {
      const d = await this.db.queryOne<{ id: string }>(
        `INSERT INTO departments (organization_id, property_id, name, code)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [orgId, resortId, dn, dn.toUpperCase().replace(/\s+/g, '_').slice(0, 12)],
      );
      deptIds[dn] = d!.id;
    }

    const emp1 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO employees (organization_id, property_id, employee_code, full_name, phone, email, department_id, joining_date)
       VALUES ($1,$2,'RR-EMP-001','Vikram Reddy','+91 98480 11223','vikram@redrushadventureresort.com',$3,'2025-04-01') RETURNING id`,
      [orgId, resortId, deptIds['Front Office']],
    );
    const emp2 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO employees (organization_id, property_id, employee_code, full_name, phone, email, department_id, joining_date)
       VALUES ($1,$2,'RR-EMP-002','Lakshmi Devi','+91 98480 22334','lakshmi@redrushadventureresort.com',$3,'2025-05-15') RETURNING id`,
      [orgId, resortId, deptIds['Housekeeping']],
    );
    const emp3 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO employees (organization_id, property_id, employee_code, full_name, phone, email, department_id, joining_date)
       VALUES ($1,$2,'RR-EMP-003','Chef Arjun Rao','+91 98480 33445','arjun@redrushadventureresort.com',$3,'2025-03-10') RETURNING id`,
      [orgId, resortId, deptIds['Kitchen']],
    );
    await this.db.query(
      `INSERT INTO employees (organization_id, property_id, employee_code, full_name, phone, email, department_id, joining_date)
       VALUES ($1,$2,'RR-EMP-004','Karthik Nair','+91 98480 44556','karthik@redrushadventureresort.com',$3,'2025-06-01')`,
      [orgId, parkId, deptIds['Management']],
    );

    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    const dayAfter = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

    await this.db.query(
      `INSERT INTO attendance (organization_id, property_id, employee_id, attendance_date, check_in_at, status)
       VALUES ($1,$2,$3,$4,NOW() - INTERVAL '3 hours','present'),
              ($1,$2,$5,$4,NOW() - INTERVAL '2 hours','present'),
              ($1,$2,$6,$4,NOW() - INTERVAL '4 hours','present')`,
      [orgId, resortId, emp1!.id, today, emp2!.id, emp3!.id],
    );

    await this.db.query(
      `INSERT INTO shifts (organization_id, property_id, name, start_time, end_time)
       VALUES ($1,$2,'Morning Shift','07:00','15:00'),
              ($1,$2,'Evening Shift','15:00','23:00'),
              ($1,$2,'Night Audit','23:00','07:00')`,
      [orgId, resortId],
    );

    // 8. Seed Housekeeping Tasks
    await this.db.query(
      `INSERT INTO housekeeping_tasks (organization_id, property_id, room_id, assigned_employee_id, task_type, priority, status, notes)
       VALUES ($1,$2,$3,$4,'checkout_clean','high','dirty','Guest checked out — full turnover required'),
              ($1,$2,$5,$4,'stayover_clean','normal','cleaning_assigned','Fresh linens & toiletries requested')`,
      [orgId, resortId, roomIds['LC-103'], emp2!.id, roomIds['GT-302']],
    );

    // 9. Seed Guests, Active Reservations, Folios & Payments
    const g1 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email, city, category, marketing_consent, whatsapp_opt_in)
       VALUES ($1,'RR-G-1001','Aarav Mehta','+91 98765 43210','aarav.mehta@example.com','Hyderabad','vip',TRUE,TRUE) RETURNING id`,
      [orgId],
    );
    const g2 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email, city, category, marketing_consent, whatsapp_opt_in)
       VALUES ($1,'RR-G-1002','Priya Deshmukh','+91 98765 11223','priya.d@example.com','Bengaluru','repeat',TRUE,TRUE) RETURNING id`,
      [orgId],
    );
    const g3 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email, city, category)
       VALUES ($1,'RR-G-1003','Rohan Kulkarni','+91 98765 99887','rohan.k@example.com','Pune','new') RETURNING id`,
      [orgId],
    );

    // Active Checked-in Reservation 1 (LC-101)
    const res1 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO reservations
       (organization_id, property_id, booking_reference, guest_id, rate_plan_id, check_in_date, check_out_date, adults, children, status, source, subtotal_amount, tax_amount, total_amount, advance_paid, balance_due, special_requests, created_by)
       VALUES ($1,$2,'RRAR-2601-A101',$3,$4,$5,$6,2,1,'checked_in','direct',17000.00,2040.00,19040.00,10000.00,9040.00,'Early sunrise kayak session requested',$7)
       RETURNING id`,
      [orgId, resortId, g1!.id, rpStd!.id, yesterday, tomorrow, ownerId],
    );
    await this.db.query(
      `INSERT INTO reservation_rooms (organization_id, property_id, reservation_id, room_id, category_id, nightly_rate, nights, line_total)
       VALUES ($1,$2,$3,$4,$5,8500.00,2,17000.00)`,
      [orgId, resortId, res1!.id, roomIds['LC-101'], catLakeside!.id],
    );
    const folio1 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO guest_folios (organization_id, property_id, reservation_id, guest_id, folio_number, status, total_charges, total_payments, balance_due)
       VALUES ($1,$2,$3,$4,'FOL-RRAR-1001','open',19040.00,10000.00,9040.00) RETURNING id`,
      [orgId, resortId, res1!.id, g1!.id],
    );
    await this.db.query(
      `INSERT INTO folio_charges (organization_id, property_id, folio_id, charge_type, description, quantity, unit_price, tax_amount, total_amount, posted_by)
       VALUES ($1,$2,$3,'accommodation','Lakeside Luxury Cottage (2 nights)',2,8500.00,2040.00,19040.00,$4)`,
      [orgId, resortId, folio1!.id, ownerId],
    );
    await this.db.query(
      `INSERT INTO payments (organization_id, property_id, payment_reference, reservation_id, guest_id, amount, payment_method, status, notes, recorded_by)
       VALUES ($1,$2,'PAY-RRAR-1001',$3,$4,10000.00,'upi','paid','Advance booking deposit',$5)`,
      [orgId, resortId, res1!.id, g1!.id, ownerId],
    );

    // Confirmed Arrival Today Reservation 2 (PV-202)
    const res2 = await this.db.queryOne<{ id: string }>(
      `INSERT INTO reservations
       (organization_id, property_id, booking_reference, guest_id, rate_plan_id, check_in_date, check_out_date, adults, children, status, source, subtotal_amount, tax_amount, total_amount, advance_paid, balance_due, created_by)
       VALUES ($1,$2,'RRAR-2601-B202',$3,$4,$5,$6,2,0,'confirmed','booking_engine',29000.00,5220.00,34220.00,15000.00,19220.00,$7)
       RETURNING id`,
      [orgId, resortId, g2!.id, rpStd!.id, today, dayAfter, ownerId],
    );
    await this.db.query(
      `INSERT INTO reservation_rooms (organization_id, property_id, reservation_id, room_id, category_id, nightly_rate, nights, line_total)
       VALUES ($1,$2,$3,$4,$5,14500.00,2,29000.00)`,
      [orgId, resortId, res2!.id, roomIds['PV-202'], catVilla!.id],
    );
    await this.db.query(
      `INSERT INTO payments (organization_id, property_id, payment_reference, reservation_id, guest_id, amount, payment_method, status, notes, recorded_by)
       VALUES ($1,$2,'PAY-RRAR-1002',$3,$4,15000.00,'card','paid','Advance payment via booking engine',$5)`,
      [orgId, resortId, res2!.id, g2!.id, ownerId],
    );

    // 10. Seed Outlets, Tables, Products & Inventory with Unique QR Tokens
    const outBistro = await this.db.queryOne<{ id: string }>(
      `INSERT INTO outlets (organization_id, property_id, name, code, outlet_type, service_charge_percent)
       VALUES ($1,$2,'Lakeside Bistro Restaurant','BISTRO','restaurant',5.00) RETURNING id`,
      [orgId, resortId],
    );
    const outPark = await this.db.queryOne<{ id: string }>(
      `INSERT INTO outlets (organization_id, property_id, name, code, outlet_type, service_charge_percent)
       VALUES ($1,$2,'Adventure Activity Counter','ADV-CTR','activity_counter',0.00) RETURNING id`,
      [orgId, parkId],
    );

    for (const t of ['T-01', 'T-02', 'T-03', 'T-04', 'Deck-1', 'Deck-2']) {
      await this.db.query(
        `INSERT INTO tables (organization_id, property_id, outlet_id, table_number, capacity)
         VALUES ($1,$2,$3,$4,4)`,
        [orgId, resortId, outBistro!.id, t],
      );
    }

    const pCatMain = await this.db.queryOne<{ id: string }>(
      `INSERT INTO product_categories (organization_id, property_id, outlet_id, name, sort_order)
       VALUES ($1,$2,$3,'Signature Mains',1) RETURNING id`,
      [orgId, resortId, outBistro!.id],
    );
    const pCatBev = await this.db.queryOne<{ id: string }>(
      `INSERT INTO product_categories (organization_id, property_id, outlet_id, name, sort_order)
       VALUES ($1,$2,$3,'Beverages & Shakes',2) RETURNING id`,
      [orgId, resortId, outBistro!.id],
    );
    const pCatAdv = await this.db.queryOne<{ id: string }>(
      `INSERT INTO product_categories (organization_id, property_id, outlet_id, name, sort_order)
       VALUES ($1,$2,$3,'Adventure Passes',1) RETURNING id`,
      [orgId, parkId, outPark!.id],
    );

    // Inventory Master
    const invCat = await this.db.queryOne<{ id: string }>(
      `INSERT INTO inventory_categories (organization_id, name) VALUES ($1,'Food & Beverage') RETURNING id`,
      [orgId],
    );
    const invCatGear = await this.db.queryOne<{ id: string }>(
      `INSERT INTO inventory_categories (organization_id, name) VALUES ($1,'Adventure Gear & Amenities') RETURNING id`,
      [orgId],
    );
    const locResort = await this.db.queryOne<{ id: string }>(
      `INSERT INTO inventory_locations (organization_id, property_id, name, is_central)
       VALUES ($1,$2,'Resort Central Store',TRUE) RETURNING id`,
      [orgId, resortId],
    );
    const locPark = await this.db.queryOne<{ id: string }>(
      `INSERT INTO inventory_locations (organization_id, property_id, name, is_central)
       VALUES ($1,$2,'Adventure Park Gear Bay',FALSE) RETURNING id`,
      [orgId, parkId],
    );
    const sup = await this.db.queryOne<{ id: string }>(
      `INSERT INTO suppliers (organization_id, name, contact_person, phone, email)
       VALUES ($1,'Deccan Hospitality Supplies','Suresh Rao','+91 90000 12345','orders@deccansupplies.in') RETURNING id`,
      [orgId],
    );

    const invItems = [
      { prop: resortId, cat: invCat!.id, loc: locResort!.id, sku: 'INV-BEV-001', name: 'Artisan Cold Brew Bottle', unit: 'bottle', cost: 85, stock: 42, min: 15, reorder: 30 },
      { prop: resortId, cat: invCat!.id, loc: locResort!.id, sku: 'INV-KIT-002', name: 'Organic Basmati Rice (25kg)', unit: 'bag', cost: 2400, stock: 3, min: 5, reorder: 8 },
      { prop: resortId, cat: invCatGear!.id, loc: locResort!.id, sku: 'INV-HK-003', name: 'Luxury Bath Linen Set', unit: 'set', cost: 650, stock: 18, min: 10, reorder: 20 },
      { prop: parkId, cat: invCatGear!.id, loc: locPark!.id, sku: 'INV-ADV-004', name: 'Zipline Safety Harness', unit: 'unit', cost: 3200, stock: 14, min: 6, reorder: 10 },
      { prop: parkId, cat: invCatGear!.id, loc: locPark!.id, sku: 'INV-ADV-005', name: 'ATV Helmet & Gloves Kit', unit: 'kit', cost: 1850, stock: 4, min: 5, reorder: 10 },
    ];
    const invIdBySku: Record<string, string> = {};
    for (const item of invItems) {
      const qrToken = `RR-QR-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const row = await this.db.queryOne<{ id: string }>(
        `INSERT INTO inventory_items
         (organization_id, property_id, category_id, supplier_id, location_id, sku, name, unit, purchase_price, current_stock, min_stock, reorder_level, qr_token)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [orgId, item.prop, item.cat, sup!.id, item.loc, item.sku, item.name, item.unit, item.cost, item.stock, item.min, item.reorder, qrToken],
      );
      invIdBySku[item.sku] = row!.id;
      await this.db.query(
        `INSERT INTO inventory_transactions
         (organization_id, property_id, item_id, location_id, transaction_type, quantity_delta, balance_after, unit_cost, notes, created_by)
         VALUES ($1,$2,$3,$4,'opening_stock',$5,$5,$6,'Initial opening balance',$7)`,
        [orgId, item.prop, row!.id, item.loc, item.stock, item.cost, ownerId],
      );
    }

    // POS Products (Resort Bistro + Adventure Park Counter)
    const productsData = [
      { prop: resortId, out: outBistro!.id, cat: pCatMain!.id, sku: 'POS-001', name: 'Telangana Natu Kodi Curry & Rice', price: 620, tax: 5, kot: true, inv: null },
      { prop: resortId, out: outBistro!.id, cat: pCatMain!.id, sku: 'POS-002', name: 'Smoked Paneer Tikka Platter', price: 480, tax: 5, kot: true, inv: null },
      { prop: resortId, out: outBistro!.id, cat: pCatMain!.id, sku: 'POS-003', name: 'Wood-Fired Margherita Pizza', price: 540, tax: 5, kot: true, inv: null },
      { prop: resortId, out: outBistro!.id, cat: pCatBev!.id, sku: 'POS-004', name: 'Artisan Cold Brew Coffee', price: 240, tax: 5, kot: false, inv: invIdBySku['INV-BEV-001'] },
      { prop: resortId, out: outBistro!.id, cat: pCatBev!.id, sku: 'POS-005', name: 'Fresh Watermelon Mint Cooler', price: 190, tax: 5, kot: false, inv: null },
      { prop: parkId, out: outPark!.id, cat: pCatAdv!.id, sku: 'ADV-001', name: 'Sarpanpally Lake Zipline Run', price: 950, tax: 18, kot: false, inv: null },
      { prop: parkId, out: outPark!.id, cat: pCatAdv!.id, sku: 'ADV-002', name: 'ATV Quad Bike Off-Road Trail (30 min)', price: 1450, tax: 18, kot: false, inv: null },
      { prop: parkId, out: outPark!.id, cat: pCatAdv!.id, sku: 'ADV-003', name: 'All-Access Adventure Day Pass', price: 2499, tax: 18, kot: false, inv: null },
    ];
    for (const p of productsData) {
      await this.db.query(
        `INSERT INTO products (organization_id, property_id, outlet_id, category_id, inventory_item_id, sku, name, selling_price, tax_rate_percent, requires_kot)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [orgId, p.prop, p.out, p.cat, p.inv, p.sku, p.name, p.price, p.tax, p.kot],
      );
    }

    // 11. Seed CRM Leads & WhatsApp Templates
    await this.db.query(
      `INSERT INTO leads (organization_id, property_id, guest_id, title, contact_name, phone, email, source, estimated_value, status, follow_up_date, notes)
       VALUES
       ($1,$2,$3,'Corporate Offsite — 12 Cottages + Zipline','Rohan Kulkarni','+91 98765 99887','rohan.k@example.com','website',185000.00,'negotiation',$4,'Requested group meal plan & ATV combo'),
       ($1,$5,NULL,'Weekend Family Adventure Group (18 Pax)','Sneha Kapoor','+91 98111 22334','sneha@example.com','whatsapp',45000.00,'follow_up',$4,'Interested in Adventure Day Cabanas')`,
      [orgId, resortId, g3!.id, today, parkId],
    );

    await this.db.query(
      `INSERT INTO whatsapp_templates (organization_id, name, event_trigger, body_template, approval_status)
       VALUES
       ($1,'booking_confirmation','booking_confirmed','Namaste {{guest_name}}, your booking {{booking_ref}} at {{property_name}} ({{check_in}} to {{check_out}}) is confirmed!','pending_provider'),
       ($1,'payment_receipt','payment_received','Thank you {{guest_name}}! We received INR {{amount}} for {{reference}} at {{property_name}}.','pending_provider'),
       ($1,'checkout_feedback','checkout_completed','Thank you for visiting {{property_name}}, {{guest_name}}! We would love your feedback.','pending_provider')`,
      [orgId],
    );

    // 12. Seed Integration Adapters (explicitly not_configured / awaiting_credentials — NEVER faked)
    const integrations = [
      { provider: 'razorpay', display: 'Razorpay Payment Gateway', status: process.env.RAZORPAY_KEY_ID ? 'awaiting_credentials' : 'not_configured' },
      { provider: 'whatsapp', display: 'WhatsApp Business Cloud API', status: process.env.WHATSAPP_ACCESS_TOKEN ? 'awaiting_credentials' : 'not_configured' },
      { provider: 'smtp_email', display: 'Transactional Email (SMTP)', status: process.env.SMTP_HOST ? 'awaiting_credentials' : 'not_configured' },
      { provider: 'sms', display: 'Transactional SMS Gateway', status: 'not_configured' },
      { provider: 'ota_channel_manager', display: 'OTA Channel Manager (Booking.com / Agoda / MMT)', status: 'not_configured' },
    ];
    for (const ig of integrations) {
      await this.db.query(
        `INSERT INTO integration_settings (organization_id, provider, display_name, status)
         VALUES ($1,$2,$3,$4) ON CONFLICT (organization_id, provider) DO NOTHING`,
        [orgId, ig.provider, ig.display, ig.status],
      );
    }

    await this.ensureOperationalStaffLogins(orgId);
    this.logger.log('Successfully seeded RED RUSH VENTURES with Resort & Adventure Park properties.');
  }

  private async ensureOperationalStaffLogins(orgId: string): Promise<void> {
    const resort = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM properties WHERE organization_id = $1 AND code = 'RRAR' LIMIT 1`,
      [orgId],
    );
    if (!resort) return;

    // Ensure housekeeping:view & housekeeping:edit permissions exist
    for (const act of ['view', 'edit']) {
      await this.db.query(
        `INSERT INTO permissions (module, action, code, description)
         VALUES ('housekeeping', $1, $2, $3)
         ON CONFLICT (code) DO NOTHING`,
        [act, `housekeeping:${act}`, `${act} access for housekeeping`],
      );
    }

    // Ensure housekeeping_staff role exists with STRICT housekeeping-only permissions (no financial/reservation access)
    let hkRole = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM roles WHERE organization_id = $1 AND slug = 'housekeeping_staff'`,
      [orgId],
    );
    if (!hkRole) {
      hkRole = await this.db.queryOne<{ id: string }>(
        `INSERT INTO roles (organization_id, name, slug, is_system)
         VALUES ($1, 'Housekeeping Staff', 'housekeeping_staff', TRUE) RETURNING id`,
        [orgId],
      );
    }
    // Reset housekeeping_staff permissions strictly to housekeeping:view & housekeeping:edit
    await this.db.query(`DELETE FROM role_permissions WHERE role_id = $1`, [hkRole!.id]);
    const hkPerms = await this.db.query<{ id: string }>(
      `SELECT id FROM permissions WHERE code IN ('housekeeping:view', 'housekeeping:edit')`,
    );
    for (const p of hkPerms.rows) {
      await this.db.query(
        `INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [hkRole!.id, p.id],
      );
    }

    // Ensure account-wide cashier role has complete resort cash-flow & accounting visibility
    let cashierRole = await this.db.queryOne<{ id: string }>(
      `SELECT id FROM roles WHERE organization_id = $1 AND slug = 'cashier'`,
      [orgId],
    );
    if (!cashierRole) {
      cashierRole = await this.db.queryOne<{ id: string }>(
        `INSERT INTO roles (organization_id, name, slug, is_system)
         VALUES ($1, 'Cashier (Resort Cash Flow)', 'cashier', TRUE) RETURNING id`,
        [orgId],
      );
    }
    const cashierPerms = await this.db.query<{ id: string }>(
      `SELECT id FROM permissions WHERE code IN (
        'dashboard:view', 'dashboard:financial_visibility',
        'pms:view', 'pms:edit',
        'pos:view', 'pos:create', 'pos:edit', 'pos:refund',
        'kot:view',
        'reports:view', 'reports:export', 'reports:financial_visibility'
      )`,
    );
    for (const p of cashierPerms.rows) {
      await this.db.query(
        `INSERT INTO role_permissions (role_id, permission_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [cashierRole!.id, p.id],
      );
    }

    const staffSeeds = [
      { email: 'housekeeping@redrushadventureresort.com', pass: 'Housekeeping@2026!', name: 'Lakshmi Devi (Housekeeping)', roleSlug: 'housekeeping_staff', allProps: false },
      { email: 'cashier@redrushadventureresort.com', pass: 'Cashier@2026!', name: 'Ravi Kumar (Chief Cashier)', roleSlug: 'cashier', allProps: true },
      { email: 'kitchen@redrushadventureresort.com', pass: 'Kitchen@2026!', name: 'Chef Arjun Rao (Kitchen KDS)', roleSlug: 'kitchen_staff', allProps: false },
    ];

    for (const s of staffSeeds) {
      const exists = await this.db.queryOne<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [s.email]);
      if (exists) {
        if (s.allProps) {
          await this.db.query(
            `UPDATE user_property_access SET access_all_properties = TRUE WHERE user_id = $1`,
            [exists.id],
          );
        }
        continue;
      }
      const role = await this.db.queryOne<{ id: string }>(
        `SELECT id FROM roles WHERE organization_id = $1 AND slug = $2`,
        [orgId, s.roleSlug],
      );
      if (!role) continue;
      const u = await this.db.queryOne<{ id: string }>(
        `INSERT INTO users (organization_id, email, password_hash, is_super_admin) VALUES ($1,$2,$3,FALSE) RETURNING id`,
        [orgId, s.email, hashPassword(s.pass)],
      );
      await this.db.query(
        `INSERT INTO user_profiles (user_id, full_name, last_property_id) VALUES ($1,$2,$3)`,
        [u!.id, s.name, resort.id],
      );
      await this.db.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2)`, [u!.id, role.id]);
      await this.db.query(
        `INSERT INTO user_property_access (user_id, property_id, access_all_properties) VALUES ($1,$2,$3)`,
        [u!.id, resort.id, s.allProps],
      );
    }
  }
}
