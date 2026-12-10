import { Global, Module } from '@nestjs/common';
import { StructuredLogger } from '../common/logger/structured-logger.service';
import { DatabaseService } from './database.service';

@Global()
@Module({
  providers: [StructuredLogger, DatabaseService],
  exports: [StructuredLogger, DatabaseService],
})
export class DatabaseModule {}
