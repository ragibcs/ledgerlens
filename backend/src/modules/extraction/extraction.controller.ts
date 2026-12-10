import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { PatchExtractionDto } from './extraction.dto';
import { ExtractionService } from './extraction.service';

@ApiTags('Extraction')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('documents')
export class ExtractionController {
  constructor(private readonly extractionService: ExtractionService) {}

  @Get(':id/extraction')
  getExtraction(@Param('id') id: string, @Query('segment') segment?: string) {
    return this.extractionService.getByDocumentId(id, segment ? parseInt(segment, 10) : 0);
  }

  @Patch(':id/extraction')
  @Roles('admin', 'reviewer')
  patchExtraction(
    @Param('id') id: string,
    @Body() dto: PatchExtractionDto,
    @Req() req: { user: { id: string } },
    @Query('segment') segment?: string,
  ) {
    return this.extractionService.patchExtraction(
      id,
      dto,
      req.user.id,
      segment ? parseInt(segment, 10) : 0,
    );
  }

  @Post(':id/approve')
  @Roles('admin', 'reviewer')
  approve(@Param('id') id: string, @Req() req: { user: { id: string } }) {
    return this.extractionService.approveDocument(id, req.user.id);
  }

  @Post(':id/reject')
  @Roles('admin', 'reviewer')
  reject(
    @Param('id') id: string,
    @Body('reason') reason: string | undefined,
    @Req() req: { user: { id: string } },
  ) {
    return this.extractionService.rejectDocument(id, req.user.id, reason);
  }
}
