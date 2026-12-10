import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString } from 'class-validator';
import { JwtAuthGuard, Roles, RolesGuard } from '../auth/auth.guards';
import { JobsService } from './jobs.service';

class ReprocessDto {
  @ApiPropertyOptional({ example: 'anthropic' })
  @IsOptional()
  @IsString()
  provider?: string;

  @ApiPropertyOptional({ example: 'claude-3-5-sonnet-latest' })
  @IsOptional()
  @IsString()
  model?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  forceExtract?: boolean;
}

@ApiTags('Jobs')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class JobsController {
  constructor(private readonly jobsService: JobsService) {}

  @Post('documents/:id/reprocess')
  @Roles('admin', 'reviewer')
  reprocess(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReprocessDto) {
    return this.jobsService.reprocessDocument(id, dto);
  }

  @Post('jobs/reprocess-failed')
  @Roles('admin', 'reviewer')
  reprocessAllFailed() {
    return this.jobsService.reprocessAllFailed();
  }

  @Get('jobs')
  listJobs(@Query('limit') limit?: string) {
    return this.jobsService.listJobs(limit ? parseInt(limit, 10) : 50);
  }

  @Get('jobs/stats')
  stats() {
    return this.jobsService.getQueueStats();
  }

  @Get('jobs/dlq')
  @Roles('admin', 'reviewer')
  dlq(@Query('limit') limit?: string) {
    return this.jobsService.listDeadLetterJobs(limit ? parseInt(limit, 10) : 50);
  }
}
