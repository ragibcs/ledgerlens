import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class LineItemPatchDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  quantity?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  unit_price?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  amount?: string | null;
}

export class PatchExtractionDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  invoice_number?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  invoice_date?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  supplier_name?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  customer_name?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  subtotal?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  tax?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  total?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  currency?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiPropertyOptional({ type: [LineItemPatchDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineItemPatchDto)
  line_items?: LineItemPatchDto[];
}
