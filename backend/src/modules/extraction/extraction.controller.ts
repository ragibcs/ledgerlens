import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SYSTEM_USER_ID } from '../../common/system-user';
import { ApproveDocumentDto, PatchExtractionDto, RejectDocumentDto } from './extraction.dto';
import { ExtractionService } from './extraction.service';

@ApiTags('Extraction')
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
  restoreVersion(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('version', ParseIntPipe) version: number,
    @Query('segment') segment?: string,
  ) {
    return this.extractionService.restoreVersion(
      id,
      version,
      SYSTEM_USER_ID,
      segment ? parseInt(segment, 10) : 0,
    );
  }

  @Patch(':id/extraction')
  patchExtraction(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PatchExtractionDto,
    @Query('segment') segment?: string,
  ) {
    return this.extractionService.patchExtraction(
      id,
      dto,
      SYSTEM_USER_ID,
      segment ? parseInt(segment, 10) : 0,
    );
  }

  @Post(':id/approve')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveDocumentDto,
  ) {
    return this.extractionService.approveDocument(id, SYSTEM_USER_ID, dto);
  }

  @Post(':id/reject')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectDocumentDto,
  ) {
    return this.extractionService.rejectDocument(id, SYSTEM_USER_ID, dto);
  }
}
