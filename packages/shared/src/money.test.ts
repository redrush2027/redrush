import test from 'node:test';
import assert from 'node:assert/strict';
import {
  toPaise,
  fromPaise,
  formatMoney,
  calculateLineItem,
  calculateInvoiceTotals,
  datesOverlap,
  calculateNights,
  calculateOccupancyPercent,
  validateRefundAmount,
  calculateIndiaHotelGstRate,
} from './money';

test('decimal-safe paise conversion avoids float drift', () => {
  assert.equal(toPaise('19.99'), 1999);
  assert.equal(toPaise(0.1) + toPaise(0.2), 30);
  assert.equal(formatMoney(toPaise('12500.50')), '12500.50');
  assert.equal(fromPaise(10050), 100.5);
});

test('GST line item calculation splits CGST and SGST accurately', () => {
  const line = calculateLineItem({
    quantity: 2,
    unitPrice: '4500.00',
    discountPercent: 10,
    taxRatePercent: 12,
  });
  // Gross 9000, 10% discount = 900, taxable = 8100, 12% GST = 972 (486 + 486), total = 9072
  assert.equal(line.grossPaise, 900000);
  assert.equal(line.discountPaise, 90000);
  assert.equal(line.taxablePaise, 810000);
  assert.equal(line.taxPaise, 97200);
  assert.equal(line.cgstPaise, 48600);
  assert.equal(line.sgstPaise, 48600);
  assert.equal(line.totalPaise, 907200);
});

test('invoice totals aggregate multiple items with order discount and service charge', () => {
  const totals = calculateInvoiceTotals(
    [
      { quantity: 2, unitPrice: '500.00', taxRatePercent: 5 },
      { quantity: 1, unitPrice: '1000.00', taxRatePercent: 18 },
    ],
    '100.00',
    5,
  );
  // Subtotal 2000, order discount 100 -> taxable 1900, tax = 50 + 180 = 230, serviceCharge 5% of 1900 = 95
  // Grand total = 1900 + 230 + 95 = 2225
  assert.equal(totals.subtotalPaise, 200000);
  assert.equal(totals.discountPaise, 10000);
  assert.equal(totals.taxPaise, 23000);
  assert.equal(totals.serviceChargePaise, 9500);
  assert.equal(totals.grandTotalPaise, 222500);
});

test('date overlap allows same-day checkout/checkin handoff and blocks overlap', () => {
  assert.equal(datesOverlap('2026-12-10', '2026-12-12', '2026-12-12', '2026-12-14'), false);
  assert.equal(datesOverlap('2026-12-10', '2026-12-13', '2026-12-12', '2026-12-14'), true);
  assert.equal(calculateNights('2026-12-10', '2026-12-13'), 3);
});

test('occupancy and refund guards enforce valid limits', () => {
  assert.equal(calculateOccupancyPercent(7, 10), 70);
  assert.equal(calculateOccupancyPercent(0, 0), 0);
  assert.deepEqual(validateRefundAmount(100000, 25000, 75000), {
    valid: true,
    maxRefundablePaise: 75000,
  });
  assert.deepEqual(validateRefundAmount(100000, 25000, 80000), {
    valid: false,
    maxRefundablePaise: 75000,
  });
});

test('India dynamic GST slab switches between 12% and 18% at INR 7,500 threshold', () => {
  assert.equal(calculateIndiaHotelGstRate(5500), 12);
  assert.equal(calculateIndiaHotelGstRate(7500), 12);
  assert.equal(calculateIndiaHotelGstRate(7501), 18);
  assert.equal(calculateIndiaHotelGstRate(14500), 18);
});
