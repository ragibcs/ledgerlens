import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ValidationService } from './validation.service';

@ApiTags('Validation')
@Controller('documents')
export class ValidationController {
  constructor(private readonly validationService: ValidationService) {}

  @Get(':id/validation')
  getValidation(@Param('id', ParseUUIDPipe) id: string) {
    return this.validationService.getDocumentValidation(id);
  }
}
