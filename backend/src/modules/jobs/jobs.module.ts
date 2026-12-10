import { Module } from '@nestjs/common';
import { SearchModule } from '../search/search.module';
import { ValidationModule } from '../validation/validation.module';
import { JobsController } from './jobs.controller';
import { JobsService } from './jobs.service';

@Module({
  imports: [ValidationModule, SearchModule],
  controllers: [JobsController],
  providers: [JobsService],
  exports: [JobsService],
})
export class JobsModule {}
