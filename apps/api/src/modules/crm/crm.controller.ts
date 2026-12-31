import { Controller, Get, Post, Patch, Param, Query, Body, UseGuards, BadRequestException, NotFoundException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { AuditService } from '../../core/audit.service';
import { generateCode } from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
} from '../../core/auth.guard';

@ApiTags('CRM & Guest Management')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('crm')
export class CrmController {
  constructor(
    private readonly db: DatabaseService,
    private readonly audit: AuditService,
  ) {}

  @Get('guests')
  @RequirePermissions('crm:view')
  async listGuests(
    @CurrentUser() user: AuthUserContext,
    @Query('category') category?: string,
    @Query('search') search?: string,
  ) {
    const params: any[] = [user.organizationId];
    let where = `g.organization_id = $1`;
    if (category && category !== 'all') {
      params.push(category);
      where += ` AND g.category = $${params.length}`;
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      where += ` AND (g.full_name ILIKE $${params.length} OR g.mobile ILIKE $${params.length} OR g.email ILIKE $${params.length})`;
    }

    const rows = await this.db.query(
      `SELECT g.*,
              (SELECT COUNT(*)::int FROM reservations r WHERE r.guest_id = g.id) AS total_visits,
              (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.guest_id = g.id AND p.status = 'paid') AS total_spent
       FROM guests g
       WHERE ${where}
       ORDER BY g.created_at DESC`,
      params,
    );
    return { guests: rows.rows };
  }

  @Post('guests')
  @RequirePermissions('crm:create')
  async createGuest(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    if (!body.fullName || !body.mobile) throw new BadRequestException('fullName and mobile are required');
    const row = await this.db.queryOne(
      `INSERT INTO guests (organization_id, guest_code, full_name, mobile, email, address, city, category, marketing_consent, whatsapp_opt_in, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        user.organizationId,
        generateCode('RRG'),
        body.fullName.trim(),
        body.mobile.trim(),
        body.email?.trim() || null,
        body.address || null,
        body.city || null,
        body.category || 'new',
        Boolean(body.marketingConsent),
        Boolean(body.whatsappOptIn),
        body.notes || null,
      ],
    );
    return { guest: row };
  }

  @Get('guests/:id/history')
  @RequirePermissions('crm:view')
  async guestHistory(@CurrentUser() user: AuthUserContext, @Param('id') id: string) {
    const guest = await this.db.queryOne(
      `SELECT * FROM guests WHERE id = $1 AND organization_id = $2`,
      [id, user.organizationId],
    );
    if (!guest) throw new NotFoundException('Guest not found');

    const [reservations, payments, feedback, communications] = await Promise.all([
      this.db.query(
        `SELECT r.*, p.name AS property_name FROM reservations r JOIN properties p ON p.id = r.property_id
         WHERE r.guest_id = $1 ORDER BY r.check_in_date DESC`,
        [id],
      ),
      this.db.query(`SELECT * FROM payments WHERE guest_id = $1 ORDER BY paid_at DESC`, [id]),
      this.db.query(`SELECT * FROM feedback WHERE guest_id = $1 ORDER BY created_at DESC`, [id]),
      this.db.query(`SELECT * FROM communication_logs WHERE guest_id = $1 ORDER BY created_at DESC`, [id]),
    ]);

    return {
      guest,
      reservations: reservations.rows,
      payments: payments.rows,
      feedback: feedback.rows,
      communications: communications.rows,
    };
  }

  @Get('enquiries')
  @RequirePermissions('crm:view')
  async listEnquiries(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT e.*, p.name AS property_name FROM enquiries e
       LEFT JOIN properties p ON p.id = e.property_id
       WHERE e.organization_id = $1 AND (e.property_id IS NULL OR e.property_id = ANY($2::uuid[]))
       ORDER BY e.created_at DESC`,
      [user.organizationId, pids],
    );
    return { enquiries: rows.rows };
  }

  @Post('enquiries')
  @RequirePermissions('crm:create')
  async createEnquiry(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    if (!body.contactName || !body.phone) throw new BadRequestException('contactName and phone required');
    const enq = await this.db.queryOne<any>(
      `INSERT INTO enquiries (organization_id, property_id, contact_name, phone, email, source, check_in_date, check_out_date, guest_count, message)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        user.organizationId,
        body.propertyId || null,
        body.contactName.trim(),
        body.phone.trim(),
        body.email || null,
        body.source || 'website',
        body.checkInDate || null,
        body.checkOutDate || null,
        body.guestCount ?? 2,
        body.message || null,
      ],
    );
    // Also create pipeline lead
    const lead = await this.db.queryOne(
      `INSERT INTO leads (organization_id, property_id, enquiry_id, title, contact_name, phone, email, source, estimated_value, status, follow_up_date, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'new',$10,$11) RETURNING *`,
      [
        user.organizationId,
        body.propertyId || null,
        enq.id,
        body.title || `Enquiry — ${body.contactName}`,
        body.contactName.trim(),
        body.phone.trim(),
        body.email || null,
        body.source || 'website',
        body.estimatedValue ?? 0,
        body.followUpDate || new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
        body.message || null,
      ],
    );
    return { enquiry: enq, lead };
  }

  @Get('leads')
  @RequirePermissions('crm:view')
  async listLeads(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT l.*, p.name AS property_name FROM leads l
       LEFT JOIN properties p ON p.id = l.property_id
       WHERE l.organization_id = $1 AND (l.property_id IS NULL OR l.property_id = ANY($2::uuid[]))
       ORDER BY l.updated_at DESC`,
      [user.organizationId, pids],
    );
    return { leads: rows.rows };
  }

  @Patch('leads/:id')
  @RequirePermissions('crm:edit')
  async updateLead(@CurrentUser() user: AuthUserContext, @Param('id') id: string, @Body() body: any) {
    const updated = await this.db.queryOne(
      `UPDATE leads
       SET status = COALESCE($1, status),
           estimated_value = COALESCE($2, estimated_value),
           follow_up_date = COALESCE($3, follow_up_date),
           notes = COALESCE($4, notes),
           updated_at = NOW()
       WHERE id = $5 AND organization_id = $6 RETURNING *`,
      [body.status ?? null, body.estimatedValue ?? null, body.followUpDate ?? null, body.notes ?? null, id, user.organizationId],
    );
    if (!updated) throw new NotFoundException('Lead not found');
    await this.audit.log({
      organizationId: user.organizationId,
      userId: user.userId,
      action: 'update',
      module: 'crm',
      recordId: id,
      newValue: body,
    });
    return { lead: updated };
  }

  @Get('feedback')
  @RequirePermissions('crm:view')
  async listFeedback(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT f.*, g.full_name AS guest_name, p.name AS property_name
       FROM feedback f
       LEFT JOIN guests g ON g.id = f.guest_id
       JOIN properties p ON p.id = f.property_id
       WHERE f.organization_id = $1 AND f.property_id = ANY($2::uuid[])
       ORDER BY f.created_at DESC`,
      [user.organizationId, pids],
    );
    return { feedback: rows.rows };
  }

  @Post('feedback')
  @RequirePermissions('crm:create')
  async createFeedback(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const row = await this.db.queryOne(
      `INSERT INTO feedback (organization_id, property_id, guest_id, reservation_id, rating, comments, is_complaint)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [
        user.organizationId,
        body.propertyId,
        body.guestId || null,
        body.reservationId || null,
        body.rating ?? 5,
        body.comments || null,
        Boolean(body.isComplaint),
      ],
    );
    return { feedback: row };
  }
}
