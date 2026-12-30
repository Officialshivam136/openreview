import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MAX_MEDIA_BYTES, presignMediaSchema, type PresignMediaInput } from '@openreview/shared';
import { JwtAuthGuard, OptionalJwtAuthGuard, RateLimitGuard } from '../common/guards';
import { CurrentUser, RateLimit } from '../common/decorators';
import type { AuthUser } from '../common/auth.types';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { MediaService } from './media.service';

@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('presign')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'media_presign', limit: 20, windowSeconds: 300 })
  presign(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(presignMediaSchema)) body: PresignMediaInput,
  ) {
    return this.mediaService.createPresignedUpload(user.id, body);
  }

  @Post(':id/finalize')
  @UseGuards(JwtAuthGuard)
  finalize(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.mediaService.finalizePresignedUpload(user.id, id);
  }

  @Post('upload')
  @UseGuards(JwtAuthGuard, RateLimitGuard)
  @RateLimit({ keyPrefix: 'media_upload', limit: 15, windowSeconds: 300 })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: { fileSize: MAX_MEDIA_BYTES },
    }),
  )
  uploadDirect(
    @CurrentUser() user: AuthUser,
    @Body('placeId') placeId: string,
    @Body('consentNoPeopleOrPii') consentRaw: string,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    if (!file) {
      throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'Image file is required.' });
    }
    if (!placeId) {
      throw new BadRequestException({ code: 'PLACE_ID_REQUIRED', message: 'placeId is required.' });
    }
    const consentConfirmed = consentRaw === 'true' || consentRaw === '1' || consentRaw === 'on';
    return this.mediaService.uploadDirect(user.id, placeId, consentConfirmed, file.buffer);
  }

  @Get(':id/signed-url')
  @UseGuards(OptionalJwtAuthGuard)
  signedUrl(@Param('id') id: string, @CurrentUser() user?: AuthUser) {
    return this.mediaService.getSignedReadUrl(id, user);
  }
}
