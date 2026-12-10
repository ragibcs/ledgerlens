import { Global, Module } from '@nestjs/common';
import { ProcessingClient } from './processing.client';

@Global()
@Module({
  providers: [ProcessingClient],
  exports: [ProcessingClient],
})
export class ProcessingClientModule {}
