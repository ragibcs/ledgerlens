import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { ApproveDocumentDto, PatchExtractionDto, RejectDocumentDto } from './extraction.dto';
import { ExtractionService } from './extraction.service';

@ApiTags('Extraction')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('documents')
export class ExtractionController {
  constructor(private readonly extractionService: ExtractionService) {}

  @Get(':id/extraction')
  getExtraction(@Param('id', ParseUUIDPipe) id: string, @Query('segment') segment?: string) {
    return this.extractionService.getByDocumentId(id, segment ? parseInt(segment, 10) : 0);
  }

  @Get(':id/extraction/versions')
  listVersions(@Param('id', ParseUUIDPipe) id: string, @Query('segment') segment?: string) {
    return this.extractionService.listVersions(id, segment ? parseInt(segment, 10) : 0);
  }

  @Post(':id/extraction/restore/:version')
  @Roles('admin', 'reviewer')
  restoreVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
    @Req() req: { user: { id: string } },
    @Query('segment') segment?: string,
  ) {
    return this.extractionService.restoreVersion(
      id,
      version,
      req.user.id,
      segment ? parseInt(segment, 10) : 0,
    );
  }

  @Patch(':id/extraction')
  @Roles('admin', 'reviewer')
  patchExtraction(
    @Param('id', ParseUUIDPipe) id: string,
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
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDocumentDto,
    @Req() req: { user: { id: string } },
  ) {
    return this.extractionService.approveDocument(id, req.user.id, dto);
  }

  @Post(':id/reject')
  @Roles('admin', 'reviewer')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDocumentDto,
    @Req() req: { user: { id: string } },
  ) {
    return this.extractionService.rejectDocument(id, req.user.id, dto);
  }
}
