import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const DECIMAL_STR_RE = /^-?\d{1,14}(?:\.\d{1,4})?$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class LineItemPatchDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string | null;

  @ApiPropertyOptional({ example: '4.0000' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_STR_RE, { message: 'quantity must be a strict decimal string (e.g. 4 or 4.50)' })
  quantity?: string | null;

  @ApiPropertyOptional({ example: '520.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_STR_RE, { message: 'unit_price must be a strict decimal string (e.g. 520.00)' })
  unit_price?: string | null;

  @ApiPropertyOptional({ example: '2080.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_STR_RE, { message: 'amount must be a strict decimal string (e.g. 2080.00)' })
  amount?: string | null;
}

export class PatchExtractionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(128)
  invoice_number?: string | null;

  @ApiPropertyOptional({ example: '2026-11-14' })
  @IsOptional()
  @IsString()
  @Matches(ISO_DATE_RE, { message: 'invoice_date must be ISO YYYY-MM-DD' })
  invoice_date?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  supplier_name?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(512)
  customer_name?: string | null;

  @ApiPropertyOptional({ example: '4490.00' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_STR_RE, { message: 'subtotal must be a strict decimal string without commas or symbols' })
  subtotal?: string | null;

  @ApiPropertyOptional({ example: '224.50' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_STR_RE, { message: 'tax must be a strict decimal string without commas or symbols' })
  tax?: string | null;

  @ApiPropertyOptional({ example: '4714.50' })
  @IsOptional()
  @IsString()
  @Matches(DECIMAL_STR_RE, { message: 'total must be a strict decimal string without commas or symbols' })
  total?: string | null;

  @ApiPropertyOptional({ example: 'USD' })
  @IsOptional()
  @IsString()
  @Length(3, 3, { message: 'currency must be a 3-letter ISO 4217 code' })
  currency?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional({ description: 'Optimistic concurrency version check' })
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;

  @ApiPropertyOptional({ type: [LineItemPatchDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => LineItemPatchDto)
  line_items?: LineItemPatchDto[];
}

export class ApproveDocumentDto {
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  acknowledgedIssueIds?: string[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  expectedVersion?: number;
}

export class RejectDocumentDto {
  @ApiProperty({ minLength: 3, example: 'Illegible scan — requested clean copy from supplier' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
