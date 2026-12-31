export * from './money';

export const SYSTEM_ROLES = [
  'super_admin',
  'org_owner',
  'property_manager',
  'front_office_manager',
  'receptionist',
  'restaurant_manager',
  'cashier',
  'kitchen_staff',
  'inventory_manager',
  'hr_manager',
  'employee',
  'accountant',
  'management_viewer',
] as const;

export type SystemRole = (typeof SYSTEM_ROLES)[number];

export const PERMISSION_ACTIONS = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'export',
  'refund',
  'financial_visibility',
] as const;

export const RESERVATION_STATUSES = [
  'enquiry',
  'tentative',
  'confirmed',
  'checked_in',
  'checked_out',
  'cancelled',
  'no_show',
] as const;

export const HOUSEKEEPING_STATUSES = [
  'dirty',
  'cleaning_assigned',
  'cleaning_in_progress',
  'clean',
  'inspected',
  'maintenance_required',
] as const;

export const KOT_STATUSES = [
  'new',
  'accepted',
  'preparing',
  'ready',
  'served',
  'cancelled',
] as const;

export const LEAD_STATUSES = [
  'new',
  'contacted',
  'follow_up',
  'interested',
  'negotiation',
  'converted',
  'lost',
] as const;
