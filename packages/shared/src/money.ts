/**
 * Decimal-safe monetary arithmetic using integer minor units (paise).
 * Never uses floating-point arithmetic for financial totals or tax splits.
 */

export function toPaise(amount: number | string): number {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) throw new Error('Invalid monetary amount');
    return Math.round(amount * 100);
  }
  const trimmed = amount.trim();
  if (!/^-?\d+(\.\d{1,4})?$/.test(trimmed)) {
    throw new Error(`Invalid monetary string: ${amount}`);
  }
  const negative = trimmed.startsWith('-');
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [whole, frac = ''] = unsigned.split('.');
  const padded = (frac + '000').slice(0, 3);
  let paise = parseInt(whole, 10) * 100 + parseInt(padded.slice(0, 2), 10);
  if (parseInt(padded[2], 10) >= 5) paise += 1;
  return negative ? -paise : paise;
}

export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatMoney(paise: number): string {
  const negative = paise < 0;
  const abs = Math.abs(Math.round(paise));
  const whole = Math.floor(abs / 100);
  const cents = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${whole}.${cents}`;
}

export interface LineItemInput {
  quantity: number;
  unitPrice: number | string;
  discountPercent?: number;
  discountAmount?: number | string;
  taxRatePercent: number;
}

export interface CalculatedLineItem {
  grossPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalPaise: number;
}

export function calculateLineItem(input: LineItemInput): CalculatedLineItem {
  if (input.quantity < 0) throw new Error('Quantity cannot be negative');
  const unitPaise = toPaise(input.unitPrice);
  const grossPaise = Math.round(unitPaise * input.quantity);

  let discountPaise = 0;
  if (input.discountAmount !== undefined) {
    discountPaise = toPaise(input.discountAmount);
  } else if (input.discountPercent && input.discountPercent > 0) {
    discountPaise = Math.round((grossPaise * input.discountPercent) / 100);
  }
  if (discountPaise > grossPaise) discountPaise = grossPaise;

  const taxablePaise = grossPaise - discountPaise;
  const taxPaise = Math.round((taxablePaise * input.taxRatePercent) / 100);
  const cgstPaise = Math.floor(taxPaise / 2);
  const sgstPaise = taxPaise - cgstPaise;
  const totalPaise = taxablePaise + taxPaise;

  return {
    grossPaise,
    discountPaise,
    taxablePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    totalPaise,
  };
}

export interface InvoiceTotals {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  serviceChargePaise: number;
  grandTotalPaise: number;
}

export function calculateInvoiceTotals(
  items: LineItemInput[],
  orderDiscountAmount: number | string = 0,
  serviceChargePercent = 0,
): InvoiceTotals {
  let subtotalPaise = 0;
  let itemDiscountPaise = 0;
  let taxablePaise = 0;
  let taxPaise = 0;
  let cgstPaise = 0;
  let sgstPaise = 0;

  for (const item of items) {
    const calc = calculateLineItem(item);
    subtotalPaise += calc.grossPaise;
    itemDiscountPaise += calc.discountPaise;
    taxablePaise += calc.taxablePaise;
    taxPaise += calc.taxPaise;
    cgstPaise += calc.cgstPaise;
    sgstPaise += calc.sgstPaise;
  }

  const orderDiscountPaise = Math.min(toPaise(orderDiscountAmount), taxablePaise);
  const adjustedTaxablePaise = taxablePaise - orderDiscountPaise;
  const serviceChargePaise =
    serviceChargePercent > 0
      ? Math.round((adjustedTaxablePaise * serviceChargePercent) / 100)
      : 0;

  const grandTotalPaise = adjustedTaxablePaise + taxPaise + serviceChargePaise;

  return {
    subtotalPaise,
    discountPaise: itemDiscountPaise + orderDiscountPaise,
    taxablePaise: adjustedTaxablePaise,
    taxPaise,
    cgstPaise,
    sgstPaise,
    serviceChargePaise,
    grandTotalPaise,
  };
}

/**
 * Date overlap check: [startA, endA) overlaps [startB, endB)
 * Standard hospitality semantics: checkout date of booking A == checkin date of booking B is NOT an overlap.
 */
export function datesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  return startA < endB && endA > startB;
}

export function calculateNights(checkIn: string, checkOut: string): number {
  const a = new Date(`${checkIn}T00:00:00Z`).getTime();
  const b = new Date(`${checkOut}T00:00:00Z`).getTime();
  const diff = Math.round((b - a) / 86_400_000);
  if (diff <= 0) throw new Error('Check-out date must be after check-in date');
  return diff;
}

export function calculateOccupancyPercent(occupiedRooms: number, totalRooms: number): number {
  if (totalRooms <= 0) return 0;
  return Math.round((occupiedRooms / totalRooms) * 10000) / 100;
}

export function validateRefundAmount(
  totalPaidPaise: number,
  alreadyRefundedPaise: number,
  requestedRefundPaise: number,
): { valid: boolean; maxRefundablePaise: number } {
  const maxRefundablePaise = Math.max(0, totalPaidPaise - alreadyRefundedPaise);
  return {
    valid: requestedRefundPaise > 0 && requestedRefundPaise <= maxRefundablePaise,
    maxRefundablePaise,
  };
}

/**
 * Dynamic Indian Hospitality GST Slab calculation based on actual post-discount nightly tariff:
 * - <= INR 7,500 / night: 12% GST (6% CGST + 6% SGST)
 * - >  INR 7,500 / night: 18% GST (9% CGST + 9% SGST)
 */
export function calculateIndiaHotelGstRate(effectiveNightlyTariffInr: number): number {
  if (effectiveNightlyTariffInr <= 0) return 0;
  return effectiveNightlyTariffInr > 7500 ? 18 : 12;
}
