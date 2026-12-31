import { Controller, Get, Post, Patch, Param, Query, Body, UseGuards, BadRequestException } from '@nestjs/common';
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { DatabaseService } from '../../core/database.service';
import { generateCode } from '../../core/crypto.util';
import {
  JwtAuthGuard,
  PermissionsGuard,
  RequirePermissions,
  CurrentUser,
  AuthUserContext,
  resolveScopedPropertyIds,
  assertSinglePropertyAccess,
} from '../../core/auth.guard';
import { toPaise, formatMoney } from '@rentcot/shared';

@ApiTags('HRMS (Human Resource Management)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, PermissionsGuard)
@Controller('hrms')
export class HrmsController {
  constructor(private readonly db: DatabaseService) {}

  @Get('departments')
  @RequirePermissions('hrms:view')
  async listDepartments(@CurrentUser() user: AuthUserContext) {
    const rows = await this.db.query(
      `SELECT * FROM departments WHERE organization_id = $1 ORDER BY name ASC`,
      [user.organizationId],
    );
    return { departments: rows.rows };
  }

  @Get('employees')
  @RequirePermissions('hrms:view')
  async listEmployees(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT e.*, d.name AS department_name, p.name AS property_name, p.code AS property_code
       FROM employees e
       LEFT JOIN departments d ON d.id = e.department_id
       JOIN properties p ON p.id = e.property_id
       WHERE e.organization_id = $1 AND e.property_id = ANY($2::uuid[])
       ORDER BY e.created_at DESC`,
      [user.organizationId, pids],
    );
    return { employees: rows.rows };
  }

  @Post('employees')
  @RequirePermissions('hrms:create')
  async createEmployee(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    if (!body.fullName) throw new BadRequestException('fullName is required');
    const row = await this.db.queryOne(
      `INSERT INTO employees
       (organization_id, property_id, employee_code, full_name, phone, email, address, department_id, joining_date, emergency_contact)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.employeeCode || generateCode('EMP'),
        body.fullName.trim(),
        body.phone || null,
        body.email || null,
        body.address || null,
        body.departmentId || null,
        body.joiningDate || new Date().toISOString().slice(0, 10),
        body.emergencyContact || null,
      ],
    );
    return { employee: row };
  }

  @Get('attendance')
  @RequirePermissions('hrms:view')
  async listAttendance(
    @CurrentUser() user: AuthUserContext,
    @Query('propertyId') propertyId?: string,
    @Query('date') date?: string,
  ) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const targetDate = date || new Date().toISOString().slice(0, 10);
    const rows = await this.db.query(
      `SELECT a.*, e.full_name AS employee_name, e.employee_code, d.name AS department_name, p.name AS property_name
       FROM attendance a
       JOIN employees e ON e.id = a.employee_id
       LEFT JOIN departments d ON d.id = e.department_id
       JOIN properties p ON p.id = a.property_id
       WHERE a.organization_id = $1 AND a.property_id = ANY($2::uuid[]) AND a.attendance_date = $3::date
       ORDER BY e.full_name ASC`,
      [user.organizationId, pids, targetDate],
    );
    return { date: targetDate, attendance: rows.rows };
  }

  @Post('attendance/mark')
  @RequirePermissions('hrms:create')
  async markAttendance(
    @CurrentUser() user: AuthUserContext,
    @Body() body: { employeeId: string; propertyId: string; date?: string; action: 'check_in' | 'check_out'; status?: string; notes?: string },
  ) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const targetDate = body.date || new Date().toISOString().slice(0, 10);

    if (body.action === 'check_in') {
      const row = await this.db.queryOne(
        `INSERT INTO attendance (organization_id, property_id, employee_id, attendance_date, check_in_at, status, notes)
         VALUES ($1,$2,$3,$4::date,NOW(),$5,$6)
         ON CONFLICT (employee_id, attendance_date)
         DO UPDATE SET check_in_at = COALESCE(attendance.check_in_at, NOW()), status = EXCLUDED.status, notes = COALESCE(EXCLUDED.notes, attendance.notes)
         RETURNING *`,
        [user.organizationId, propertyId, body.employeeId, targetDate, body.status || 'present', body.notes || null],
      );
      return { attendance: row };
    } else {
      const row = await this.db.queryOne(
        `UPDATE attendance SET check_out_at = NOW(), notes = COALESCE($1, notes)
         WHERE employee_id = $2 AND attendance_date = $3::date RETURNING *`,
        [body.notes || null, body.employeeId, targetDate],
      );
      return { attendance: row };
    }
  }

  @Get('shifts')
  @RequirePermissions('hrms:view')
  async listShifts(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const shifts = await this.db.query(
      `SELECT * FROM shifts WHERE organization_id = $1 AND property_id = ANY($2::uuid[]) ORDER BY start_time`,
      [user.organizationId, pids],
    );
    const assignments = await this.db.query(
      `SELECT sa.*, e.full_name AS employee_name, s.name AS shift_name, s.start_time, s.end_time
       FROM shift_assignments sa
       JOIN employees e ON e.id = sa.employee_id
       JOIN shifts s ON s.id = sa.shift_id
       WHERE sa.organization_id = $1 AND sa.property_id = ANY($2::uuid[])
       ORDER BY sa.shift_date DESC LIMIT 50`,
      [user.organizationId, pids],
    );
    return { shifts: shifts.rows, assignments: assignments.rows };
  }

  @Get('leaves')
  @RequirePermissions('hrms:view')
  async listLeaves(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT lr.*, e.full_name AS employee_name, e.employee_code, p.name AS property_name
       FROM leave_requests lr
       JOIN employees e ON e.id = lr.employee_id
       JOIN properties p ON p.id = lr.property_id
       WHERE lr.organization_id = $1 AND lr.property_id = ANY($2::uuid[])
       ORDER BY lr.created_at DESC`,
      [user.organizationId, pids],
    );
    return { leaves: rows.rows };
  }

  @Post('leaves')
  @RequirePermissions('hrms:create')
  async createLeave(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const row = await this.db.queryOne(
      `INSERT INTO leave_requests (organization_id, property_id, employee_id, leave_type, start_date, end_date, reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [user.organizationId, propertyId, body.employeeId, body.leaveType || 'casual', body.startDate, body.endDate, body.reason],
    );
    return { leave: row };
  }

  @Patch('leaves/:id')
  @RequirePermissions('hrms:approve')
  async reviewLeave(@CurrentUser() user: AuthUserContext, @Param('id') id: string, @Body() body: { status: 'approved' | 'rejected' }) {
    const row = await this.db.queryOne(
      `UPDATE leave_requests SET status = $1, reviewed_by = $2, reviewed_at = NOW()
       WHERE id = $3 AND organization_id = $4 RETURNING *`,
      [body.status, user.userId, id, user.organizationId],
    );
    return { leave: row };
  }

  @Get('salaries')
  @RequirePermissions('hrms:view')
  async listSalaries(@CurrentUser() user: AuthUserContext, @Query('propertyId') propertyId?: string) {
    const pids = resolveScopedPropertyIds(user, propertyId);
    const rows = await this.db.query(
      `SELECT sr.*, e.full_name AS employee_name, e.employee_code
       FROM salary_records sr JOIN employees e ON e.id = sr.employee_id
       WHERE sr.organization_id = $1 AND sr.property_id = ANY($2::uuid[])
       ORDER BY sr.pay_month DESC`,
      [user.organizationId, pids],
    );
    return { salaries: rows.rows };
  }

  @Post('salaries')
  @RequirePermissions('hrms:create')
  async createSalary(@CurrentUser() user: AuthUserContext, @Body() body: any) {
    const propertyId = assertSinglePropertyAccess(user, body.propertyId);
    const net =
      toPaise(body.basicSalary || 0) +
      toPaise(body.allowances || 0) -
      toPaise(body.advances || 0) -
      toPaise(body.deductions || 0);
    const row = await this.db.queryOne(
      `INSERT INTO salary_records (organization_id, property_id, employee_id, pay_month, basic_salary, allowances, advances, deductions, net_payable, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [
        user.organizationId,
        propertyId,
        body.employeeId,
        body.payMonth,
        body.basicSalary || 0,
        body.allowances || 0,
        body.advances || 0,
        body.deductions || 0,
        formatMoney(Math.max(0, net)),
        body.notes || null,
      ],
    );
    return { salary: row };
  }
}
