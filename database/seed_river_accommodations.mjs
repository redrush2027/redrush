import pg from '../apps/api/node_modules/pg/lib/index.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, '../apps/api/.env');
const env = fs.readFileSync(envPath, 'utf8');
const dbUrlMatch = env.match(/^DATABASE_URL=(.+)$/m);
if (!dbUrlMatch || !dbUrlMatch[1].trim()) {
  throw new Error('DATABASE_URL missing in apps/api/.env');
}

const RIVER_CATEGORIES = [
  // A. Multiple-unit categories (30 units total)
  {
    code: 'GANGA',
    name: 'Ganga',
    internalName: 'Hilltop',
    accommodationType: 'cottage',
    zoneName: 'Hilltop Zone',
    location: 'Hilltop Ridge, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 4,
    isStandalone: false,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 8500.0,
    maxAdults: 3,
    maxChildren: 2,
    taxRatePercent: 18.0,
    amenities: ['Hilltop View', 'AC', 'Wi-Fi', 'Private Sit-out', 'En-suite Bath'],
    description: 'Elevated hilltop accommodation units with panoramic views of Sarpanpally Lake. Tariff pending final confirmation.',
  },
  {
    code: 'GODAVARI',
    name: 'Godavari',
    internalName: 'Midland',
    accommodationType: 'cottage',
    zoneName: 'Midland Zone',
    location: 'Midland Terrace, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 2,
    isStandalone: false,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 7000.0,
    maxAdults: 3,
    maxChildren: 2,
    taxRatePercent: 12.0,
    amenities: ['Midland Garden View', 'AC', 'Wi-Fi', 'En-suite Bath'],
    description: 'Tranquil midland accommodation units nestled between the hilltop and valley zones. Tariff pending final confirmation.',
  },
  {
    code: 'KRISHNA',
    name: 'Krishna',
    internalName: 'Valleys',
    accommodationType: 'cottage',
    zoneName: 'Valley Zone',
    location: 'Valley Lawn, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 3,
    isStandalone: false,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 7500.0,
    maxAdults: 3,
    maxChildren: 2,
    taxRatePercent: 12.0,
    amenities: ['Valley View', 'AC', 'Wi-Fi', 'Lawn Access', 'En-suite Bath'],
    description: 'Scenic valley-side accommodation units surrounded by lush greenery. Tariff pending final confirmation.',
  },
  {
    code: 'YAMUNA',
    name: 'Yamuna',
    internalName: 'Container Cabins',
    accommodationType: 'room',
    zoneName: 'Container Cabin Enclave',
    location: 'Container Enclave, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 16,
    isStandalone: false,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 5500.0,
    maxAdults: 2,
    maxChildren: 1,
    taxRatePercent: 12.0,
    amenities: ['AC', 'Wi-Fi', 'Modern Cabin Interior', 'En-suite Bath'],
    description: 'Contemporary eco-styled container cabin rooms designed for couples and small groups. Tariff pending final confirmation.',
  },
  {
    code: 'SINDHU',
    name: 'Sindhu',
    internalName: 'Suites',
    accommodationType: 'suite',
    zoneName: 'Suite Wing',
    location: 'Suite Wing, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 5,
    isStandalone: false,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 12000.0,
    maxAdults: 4,
    maxChildren: 2,
    taxRatePercent: 18.0,
    amenities: ['Spacious Suite', 'Living Lounge', 'AC', 'Wi-Fi', 'Premium Amenities'],
    description: 'Spacious signature suites offering elevated comfort and lounge seating. Tariff pending final confirmation.',
  },
  // B. Single-property standalone categories (3 standalone units, NO numbering!)
  {
    code: 'BRAHMAPUTRA',
    name: 'Brahmaputra',
    internalName: 'Twin Container – Neem',
    accommodationType: 'villa',
    zoneName: 'Standalone Enclave',
    location: 'Neem Grove, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 1,
    isStandalone: true,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 9500.0,
    maxAdults: 4,
    maxChildren: 2,
    taxRatePercent: 18.0,
    amenities: ['Standalone Property', 'Twin Container Layout', 'Neem Grove', 'AC', 'Wi-Fi'],
    description: 'Standalone twin container property shaded by neem trees. Tariff pending final confirmation.',
  },
  {
    code: 'NARMADA',
    name: 'Narmada',
    internalName: 'Twin Container – Banyan',
    accommodationType: 'villa',
    zoneName: 'Standalone Enclave',
    location: 'Banyan Grove, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 1,
    isStandalone: true,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 9500.0,
    maxAdults: 4,
    maxChildren: 2,
    taxRatePercent: 18.0,
    amenities: ['Standalone Property', 'Twin Container Layout', 'Banyan Grove', 'AC', 'Wi-Fi'],
    description: 'Standalone twin container property nestled near the banyan canopy. Tariff pending final confirmation.',
  },
  {
    code: 'KAVERI',
    name: 'Kaveri',
    internalName: 'Container Mini',
    accommodationType: 'room',
    zoneName: 'Standalone Enclave',
    location: 'Mini Cabin Corner, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 1,
    isStandalone: true,
    isPendingInventory: false,
    pricingMode: 'per_unit',
    weatherSensitive: false,
    basePrice: 4500.0,
    maxAdults: 2,
    maxChildren: 0,
    taxRatePercent: 12.0,
    amenities: ['Standalone Mini Cabin', 'AC', 'Wi-Fi', 'Cozy Retreat'],
    description: 'Standalone compact mini container retreat ideal for solo travelers or couples. Tariff pending final confirmation.',
  },
  // C. Campsite category (Pending confirmation — ZERO fabricated units!)
  {
    code: 'TUNGABHADRA',
    name: 'Tungabhadra',
    internalName: 'Standard Tents',
    accommodationType: 'tent',
    zoneName: 'Campsite Zone',
    location: 'Lakeside Campsite, Sy No 97, Sarpanpally Lake Road, Vikarabad',
    unitCount: 0,
    isStandalone: false,
    isPendingInventory: true,
    pricingMode: 'per_person',
    tentSetupType: 'swiss_tent',
    weatherSensitive: true,
    basePrice: 1800.0,
    maxAdults: 2,
    maxChildren: 2,
    taxRatePercent: 12.0,
    amenities: ['Standard Tent Pitch', 'Common Washrooms', 'Campsite Access', 'Bonfire Zone Access'],
    description: 'Campsite standard tent category (unit count pending confirmation). Luxury Tent Upgrade is available as an add-on package.',
  },
];

async function run() {
  const pool = new pg.Pool({ connectionString: dbUrlMatch[1].trim(), ssl: { rejectUnauthorized: false } });
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Identify Red Rush Adventure Resort (RRAR)
    const resortRes = await client.query(
      `SELECT id, organization_id, name, code FROM properties WHERE code = 'RRAR' LIMIT 1`,
    );
    if (resortRes.rows.length === 0) throw new Error('Property RRAR not found');
    const { id: resortId, organization_id: orgId } = resortRes.rows[0];

    // 2. Clean up temporary QA artifacts from previous browser audit
    await client.query(`DELETE FROM users WHERE email = 'qa.browser.staff@redrush.qa'`);
    const qaResv = await client.query(`SELECT id, guest_id FROM reservations WHERE booking_reference = 'RRAR-261231-107569'`);
    for (const r of qaResv.rows) {
      await client.query(`DELETE FROM payments WHERE reservation_id = $1`, [r.id]);
      await client.query(`DELETE FROM reservations WHERE id = $1`, [r.id]);
      await client.query(`DELETE FROM guests WHERE id = $1 AND email = 'qabrowser@redrush.qa'`, [r.guest_id]);
    }
    const qaPos = await client.query(`SELECT id FROM pos_orders WHERE order_number = 'ORD-261231-B70738'`);
    for (const o of qaPos.rows) {
      await client.query(`DELETE FROM payments WHERE pos_order_id = $1`, [o.id]);
      await client.query(`DELETE FROM kot_orders WHERE pos_order_id = $1`, [o.id]);
      await client.query(`DELETE FROM invoices WHERE pos_order_id = $1`, [o.id]);
      await client.query(`DELETE FROM pos_orders WHERE id = $1`, [o.id]);
    }
    await client.query(`DELETE FROM notifications WHERE title LIKE '%RRAR-261231-107569%' OR message LIKE '%QA Browser%'`);
    await client.query(`UPDATE properties SET invoice_counter = GREATEST(1000, invoice_counter - 1) WHERE id = $1 AND invoice_counter = 1001`, [resortId]);

    // 3. Preserve historical demo categories/units safely by marking superseded demo seed records inactive/archived
    //    (Never deletes rows referenced by historical bookings RRAR-2601-A101 / RRAR-2601-B202!)
    const legacyCodes = ['LLC', 'SPV', 'FGT'];
    await client.query(
      `UPDATE room_categories
       SET status = 'inactive',
           internal_name = COALESCE(internal_name, name),
           updated_at = NOW()
       WHERE property_id = $1 AND code = ANY($2::text[])`,
      [resortId, legacyCodes],
    );
    await client.query(
      `UPDATE rooms
       SET is_active = FALSE,
           is_archived = TRUE,
           operational_status = 'inactive',
           updated_at = NOW()
       WHERE property_id = $1
         AND category_id IN (
           SELECT id FROM room_categories WHERE property_id = $1 AND code = ANY($2::text[])
         )`,
      [resortId, legacyCodes],
    );

    // 4. Upsert all 9 confirmed river-named categories & their confirmed individual units
    const summary = [];
    for (const cat of RIVER_CATEGORIES) {
      const catRowRes = await client.query(
        `INSERT INTO room_categories
         (organization_id, property_id, name, internal_name, code, accommodation_type,
          base_price, max_adults, max_children, tax_rate_percent, amenities, description,
          pricing_mode, tent_setup_type, zone_name, location, weather_sensitive,
          is_standalone, is_pending_inventory, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,'active')
         ON CONFLICT (property_id, code) DO UPDATE SET
           name = EXCLUDED.name,
           internal_name = EXCLUDED.internal_name,
           accommodation_type = EXCLUDED.accommodation_type,
           zone_name = EXCLUDED.zone_name,
           location = EXCLUDED.location,
           is_standalone = EXCLUDED.is_standalone,
           is_pending_inventory = EXCLUDED.is_pending_inventory,
           weather_sensitive = EXCLUDED.weather_sensitive,
           pricing_mode = EXCLUDED.pricing_mode,
           tent_setup_type = EXCLUDED.tent_setup_type,
           status = 'active',
           updated_at = NOW()
         RETURNING id`,
        [
          orgId,
          resortId,
          cat.name,
          cat.internalName,
          cat.code,
          cat.accommodationType,
          cat.basePrice,
          cat.maxAdults,
          cat.maxChildren,
          cat.taxRatePercent,
          JSON.stringify(cat.amenities),
          cat.description,
          cat.pricingMode,
          cat.tentSetupType || null,
          cat.zoneName,
          cat.location,
          cat.weatherSensitive,
          cat.isStandalone,
          cat.isPendingInventory,
        ],
      );
      const categoryId = catRowRes.rows[0].id;

      const createdUnits = [];
      if (cat.isStandalone) {
        // Standalone single property: NO 01 / 02 numbering!
        const displayName = cat.name;
        const unitCode = `RRAR-${cat.code}`;
        const uRes = await client.query(
          `INSERT INTO rooms
           (organization_id, property_id, category_id, room_number, unit_code, name, floor,
            adult_capacity, child_capacity, operational_status, housekeeping_status, is_active, is_archived, notes)
           VALUES ($1,$2,$3,$4,$5,$6,'Ground',$7,$8,'available','clean',TRUE,FALSE,$9)
           ON CONFLICT (property_id, room_number) DO UPDATE SET
             category_id = EXCLUDED.category_id,
             unit_code = EXCLUDED.unit_code,
             name = EXCLUDED.name,
             is_active = TRUE,
             is_archived = FALSE,
             updated_at = NOW()
           RETURNING id, room_number, unit_code`,
          [
            orgId,
            resortId,
            categoryId,
            displayName,
            unitCode,
            displayName,
            cat.maxAdults,
            cat.maxChildren,
            `Standalone property (${cat.internalName})`,
          ],
        );
        createdUnits.push(uRes.rows[0]);
      } else {
        // Multiple units (or 0 for Tungabhadra pending confirmation)
        for (let i = 1; i <= cat.unitCount; i++) {
          const seq = String(i).padStart(2, '0');
          const displayName = `${cat.name} ${seq}`;
          const unitCode = `RRAR-${cat.code}-${seq}`;
          const uRes = await client.query(
            `INSERT INTO rooms
             (organization_id, property_id, category_id, room_number, unit_code, name, floor,
              adult_capacity, child_capacity, operational_status, housekeeping_status, is_active, is_archived, notes)
             VALUES ($1,$2,$3,$4,$5,$6,'Ground',$7,$8,'available','clean',TRUE,FALSE,$9)
             ON CONFLICT (property_id, room_number) DO UPDATE SET
               category_id = EXCLUDED.category_id,
               unit_code = EXCLUDED.unit_code,
               name = EXCLUDED.name,
               is_active = TRUE,
               is_archived = FALSE,
               updated_at = NOW()
             RETURNING id, room_number, unit_code`,
            [
              orgId,
              resortId,
              categoryId,
              displayName,
              unitCode,
              displayName,
              cat.maxAdults,
              cat.maxChildren,
              `${cat.internalName} — Unit ${seq}`,
            ],
          );
          createdUnits.push(uRes.rows[0]);
        }
      }

      summary.push({
        category: cat.name,
        internalName: cat.internalName,
        unitCount: createdUnits.length,
        isPending: cat.isPendingInventory,
        units: createdUnits.map((u) => u.room_number),
      });
    }

    // 5. Configure "Luxury Tent Upgrade" as an Add-On package (NOT a separate category)
    const existingAddon = await client.query(
      `SELECT id FROM glamping_addons WHERE property_id = $1 AND LOWER(name) = 'luxury tent upgrade' LIMIT 1`,
      [resortId],
    );
    if (existingAddon.rows.length === 0) {
      await client.query(
        `INSERT INTO glamping_addons
         (organization_id, property_id, name, category, description, price, pricing_unit, tax_rate_percent, is_active)
         VALUES ($1,$2,'Luxury Tent Upgrade','camping','Optional luxury upgrade package for Tungabhadra standard campsite tents (bedding, fan/cooler, ambient lighting). Final tariff configurable by admin.',1500.00,'per_night',12.00,TRUE)`,
        [orgId, resortId],
      );
    }

    // 6. Strict verification inside transaction before commit
    const checkCounts = await client.query(
      `SELECT rc.name, rc.internal_name, rc.is_standalone, rc.is_pending_inventory,
              COUNT(r.id) FILTER (WHERE COALESCE(r.is_archived, FALSE) = FALSE AND COALESCE(r.is_active, TRUE) = TRUE)::int AS active_units
       FROM room_categories rc
       LEFT JOIN rooms r ON r.category_id = rc.id
       WHERE rc.property_id = $1 AND rc.status = 'active'
       GROUP BY rc.id, rc.name, rc.internal_name, rc.is_standalone, rc.is_pending_inventory
       ORDER BY rc.name`,
      [resortId],
    );

    const totalUnits = checkCounts.rows.reduce((acc, r) => acc + r.active_units, 0);
    if (totalUnits !== 33) {
      throw new Error(`Expected exactly 33 active confirmed units on RRAR, got ${totalUnits}`);
    }

    await client.query('COMMIT');
    console.log('RIVER_ACCOMMODATION_SEED_COMMITTED');
    console.log('CATEGORY_SUMMARY:', JSON.stringify(checkCounts.rows, null, 2));
    console.log('TOTAL_ACTIVE_UNITS_RRAR:', totalUnits);
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('SEED_FAILED_ROLLED_BACK:', e);
    process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

run();
