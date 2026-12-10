import { Controller, Get, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/auth.guards';
import { ValidationService } from './validation.service';

@ApiTags('Validation')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('documents')
export class ValidationController {
  constructor(private readonly validationService: ValidationService) {}

  @Get(':id/validation')
  getValidation(@Param('id', ParseUUIDPipe) id: string) {
    return this.validationService.getDocumentValidation(id);
  }
}
