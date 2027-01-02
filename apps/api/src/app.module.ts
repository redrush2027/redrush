import { Module } from '@nestjs/common';
import { DatabaseService } from './core/database.service';
import { SeedService } from './core/seed.service';
import { AuditService } from './core/audit.service';
import { EventsService } from './core/events.service';
import { RazorpayService } from './core/razorpay.service';
import { JwtAuthGuard, PermissionsGuard } from './core/auth.guard';
import { AuthController } from './modules/auth/auth.controller';
import { PropertiesController } from './modules/properties/properties.controller';
import { PmsController } from './modules/pms/pms.controller';
import { PmsAdvancedController } from './modules/pms/pms-advanced.controller';
import { GlampingController } from './modules/pms/glamping.controller';
import { ActivitiesController } from './modules/pms/activities.controller';
import { BulkImportController } from './modules/pms/bulk-import.controller';
import { EnterpriseSuiteController } from './modules/pms/enterprise-suite.controller';
import { PosController } from './modules/pos/pos.controller';
import { KotController } from './modules/kot/kot.controller';
import { InventoryController } from './modules/inventory/inventory.controller';
import { CrmController } from './modules/crm/crm.controller';
import { HrmsController } from './modules/hrms/hrms.controller';
import { DashboardController } from './modules/dashboard/dashboard.controller';
import { ReportsController } from './modules/reports/reports.controller';
import { AccountingController } from './modules/accounting/accounting.controller';
import { PublicBookingController } from './modules/booking/public-booking.controller';
import { IntegrationsController } from './modules/integrations/integrations.controller';
import { SuperMasterController } from './modules/integrations/super-master.controller';

@Module({
  controllers: [
    AuthController,
    PropertiesController,
    PmsController,
    PmsAdvancedController,
    GlampingController,
    ActivitiesController,
    BulkImportController,
    EnterpriseSuiteController,
    PosController,
    KotController,
    InventoryController,
    CrmController,
    HrmsController,
    DashboardController,
    ReportsController,
    AccountingController,
    PublicBookingController,
    IntegrationsController,
    SuperMasterController,
  ],
  providers: [DatabaseService, SeedService, AuditService, EventsService, RazorpayService, JwtAuthGuard, PermissionsGuard],
  exports: [DatabaseService, AuditService, EventsService, RazorpayService],
})
export class AppModule {}
