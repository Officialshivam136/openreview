import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  createPlaceSchema,
  listPlacesQuerySchema,
  mergePlacesSchema,
  updatePlaceSchema,
  type CreatePlaceInput,
  type ListPlacesQuery,
  type MergePlacesInput,
  type UpdatePlaceInput,
} from '@openreview/shared';
import { JwtAuthGuard, RolesGuard } from '../common/guards';
import { CurrentUser, Roles } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AdminService } from './admin.service';

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin', 'moderator')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  @Get('places')
  listPlaces(@Query(new ZodValidationPipe(listPlacesQuerySchema)) query: ListPlacesQuery) {
    return this.adminService.listPlaces(query);
  }

  @Post('places')
  @Roles('admin')
  createPlace(
    @Body(new ZodValidationPipe(createPlaceSchema)) body: CreatePlaceInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.adminService.createPlace(body, actor);
  }

  @Patch('places/:id')
  @Roles('admin')
  updatePlace(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updatePlaceSchema)) body: UpdatePlaceInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.adminService.updatePlace(id, body, actor);
  }

  @Get('places/duplicates')
  duplicates() {
    return this.adminService.findDuplicateCandidates();
  }

  @Post('places/merge')
  @Roles('admin')
  mergePlaces(
    @Body(new ZodValidationPipe(mergePlacesSchema)) body: MergePlacesInput,
    @CurrentUser() actor: AuthUser,
  ) {
    return this.adminService.mergePlaces(body, actor);
  }

  @Get('audit-events')
  @Roles('admin')
  auditEvents(@Query('page') page?: string, @Query('limit') limit?: string) {
    return this.adminService.listAuditEvents(Number(page ?? 1), Number(limit ?? 50));
  }
}
