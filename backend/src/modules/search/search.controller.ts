import { Controller, Get, Query } from '@nestjs/common';
import { ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsISO8601, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { SearchService } from './search.service';

const DECIMAL_FILTER_RE = /^-?\d{1,14}(?:\.\d{1,4})?$/;

export class SearchQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  q?: string;

  @ApiPropertyOptional({ enum: ['keyword', 'semantic', 'hybrid'] })
  @IsOptional()
  @IsIn(['keyword', 'semantic', 'hybrid'])
  mode?: 'keyword' | 'semantic' | 'hybrid';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  supplier?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  date_from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsISO8601()
  date_to?: string;

  @ApiPropertyOptional({ example: 'USD' })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiPropertyOptional({ example: '100.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_FILTER_RE, { message: 'amount_min must be a valid decimal string' })
  amount_min?: string;

  @ApiPropertyOptional({ example: '5000.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_FILTER_RE, { message: 'amount_max must be a valid decimal string' })
  amount_max?: string;

  @ApiPropertyOptional({ enum: ['clean', 'needs_review', 'has_errors', 'approved'] })
  @IsOptional()
  @IsIn(['clean', 'needs_review', 'has_errors', 'approved'])
  validation_status?: 'clean' | 'needs_review' | 'has_errors' | 'approved';

  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @IsIn(['true', 'false'])
  needs_review?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

@ApiTags('Search')
@Controller('search')
export class SearchController {
  constructor(private readonly searchService: SearchService) {}

  @Get()
  search(@Query() query: SearchQueryDto) {
    return this.searchService.search(query);
  }
}
