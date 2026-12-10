import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Req,
  Res,
  Sse,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import * as fs from 'fs';
import { Observable } from 'rxjs';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { JobsService } from '../jobs/jobs.service';
import { DocumentsService } from './documents.service';

@ApiTags('Documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly jobsService: JobsService,
  ) {}

  @Post()
  @Roles('admin', 'reviewer')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('files', 25))
  upload(
    @UploadedFiles() files: Express.Multer.File[],
    @Body('provider') provider: string | undefined,
    @Body('model') model: string | undefined,
    @Req() req: { user: { id: string } },
  ) {
    return this.documentsService.uploadDocuments(files, req.user.id, provider, model);
  }

  @Get('stats/summary')
  summary() {
    return this.documentsService.getDashboardSummary();
  }

  @Get()
  list(
    @Query('status') status?: string,
    @Query('source_type') source_type?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.documentsService.listDocuments({
      status,
      source_type,
      q,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get(':id')
  detail(@Param('id') id: string) {
    return this.documentsService.getDocumentDetail(id);
  }

  @Get(':id/file')
  async download(@Param('id') id: string, @Res() res: Response) {
    const { storedPath, filename, mime } = await this.documentsService.getDocumentFilePath(id);
    if (!fs.existsSync(storedPath)) {
      res.status(404).json({ error: { code: 'FILE_MISSING', message: 'Stored file not found on disk.', details: {} } });
      return;
    }
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    fs.createReadStream(storedPath).pipe(res);
  }

  @Sse(':id/events')
  events(@Param('id') id: string): Observable<MessageEvent> {
    return this.jobsService.streamDocumentEvents(id);
  }
}
