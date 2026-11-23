import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';

/** `/v1/admin/*`: reports, metrics and imported-event approval for admins. */
@Module({ controllers: [AdminController], providers: [AdminService] })
export class AdminModule {}
