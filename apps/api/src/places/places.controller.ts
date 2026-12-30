import { Controller, Get, Param, Query } from '@nestjs/common';
import { listPlacesQuerySchema, type ListPlacesQuery } from '@openreview/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { PlacesService } from './places.service';

@Controller('places')
export class PlacesController {
  constructor(private readonly placesService: PlacesService) {}

  @Get()
  list(@Query(new ZodValidationPipe(listPlacesQuerySchema)) query: ListPlacesQuery) {
    return this.placesService.listPlaces(query, false);
  }

  @Get('meta/summary')
  summary() {
    return this.placesService.getMetaSummary();
  }

  @Get(':idOrSlug')
  getOne(@Param('idOrSlug') idOrSlug: string) {
    return this.placesService.getPlaceByIdOrSlug(idOrSlug);
  }
}
