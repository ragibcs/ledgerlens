import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  Sse,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import * as crypto from 'crypto';
import { Response } from 'express';
import * as fs from 'fs';
import { diskStorage } from 'multer';
import * as path from 'path';
import { Observable } from 'rxjs';
import { sanitizeFilename } from '../../common/utils/magic-bytes.util';
import { SYSTEM_USER_ID } from '../../common/system-user';
import { JobsService } from '../jobs/jobs.service';
import { DocumentsService } from './documents.service';

const TMP_UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './storage/uploads', '..', 'tmp');
const MAX_UPLOAD_BYTES = parseInt(process.env.MAX_FILE_SIZE_MB || '200', 10) * 1024 * 1024;

@ApiTags('Documents')
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly documentsService: DocumentsService,
    private readonly jobsService: JobsService,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('files', 25, {
      storage: diskStorage({
        destination: (_req, _file, cb) => {
          fs.mkdirSync(TMP_UPLOAD_DIR, { recursive: true });
          cb(null, TMP_UPLOAD_DIR);
        },
        filename: (_req, file, cb) => {
          cb(null, `${Date.now()}-${crypto.randomUUID()}-${sanitizeFilename(file.originalname)}`);
        },
      }),
      limits: {
        fileSize: MAX_UPLOAD_BYTES,
        files: 25,
      },
    }),
  )
  upload(
    @UploadedFiles() files: Express.Multer.File[],
    @Body('provider') provider: string | undefined,
    @Body('model') model: string | undefined,
  ) {
    return this.documentsService.uploadDocuments(files, SYSTEM_USER_ID, provider, model);
  }

  @Get('stats/summary')
  summary() {
    return this.documentsService.getDashboardSummary();
  }

  @Post('bulk-approve')
  bulkApprove() {
    return this.documentsService.bulkApproveClean(SYSTEM_USER_ID);
  }

  @Get('export')
  async exportApproved(@Query('format') format: string | undefined, @Res() res: Response) {
    const fmt = format === 'json' ? 'json' : 'csv';
    const out = await this.documentsService.exportApproved(fmt);
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="ledgerlight-approved.${fmt}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(out.body);
  }

  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.documentsService.deleteDocument(id, SYSTEM_USER_ID);
  }

  @Get()
  list(
    @Query('status') status?: string,
    @Query('source_type') source_type?: string,
    @Query('supplier') supplier?: string,
    @Query('date_from') date_from?: string,
    @Query('date_to') date_to?: string,
    @Query('q') q?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.documentsService.listDocuments({
      status,
      source_type,
      supplier,
      date_from,
      date_to,
      q,
      page: page ? parseInt(page, 10) : 1,
      limit: limit ? parseInt(limit, 10) : 20,
    });
  }

  @Get(':id')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.documentsService.getDocumentDetail(id);
  }

  @Get(':id/file')
  async download(@Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { storedPath, filename, mime } = await this.documentsService.getDocumentFilePath(id);
    const uploadDir = path.resolve(this.config.get<string>('uploadDir') || './storage/uploads');
    const resolvedPath = path.resolve(storedPath);
    if (!resolvedPath.startsWith(uploadDir + path.sep) && resolvedPath !== uploadDir) {
      res.status(403).json({
        error: { code: 'FORBIDDEN_PATH', message: 'File path is outside permitted storage root.', details: {} },
      });
      return;
    }
    if (!fs.existsSync(resolvedPath)) {
      res.status(404).json({ error: { code: 'FILE_MISSING', message: 'Stored file not found on disk.', details: {} } });
      return;
    }
    const safeName = sanitizeFilename(filename).replace(/"/g, '');
    const isSafeInline = mime === 'application/pdf' || mime.startsWith('image/');
    res.setHeader('Content-Type', mime);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Content-Disposition', `${isSafeInline ? 'inline' : 'attachment'}; filename="${safeName}"`);
    fs.createReadStream(resolvedPath).pipe(res);
  }

  @Sse(':id/events')
  events(@Param('id', ParseUUIDPipe) id: string): Observable<MessageEvent> {
    return this.jobsService.streamDocumentEvents(id);
  }
}
