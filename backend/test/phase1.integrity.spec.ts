import { ConflictException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { assertValidTransition } from '../src/modules/documents/document-state.machine';
import { PatchExtractionDto } from '../src/modules/extraction/extraction.dto';

describe('LL-D03 & LL-D04 State machine and strict PATCH DTO', () => {
  it('blocks approving a queued or failed document via state machine', () => {
    expect(() => assertValidTransition('queued', 'approved')).toThrow(ConflictException);
    expect(() => assertValidTransition('failed', 'approved')).toThrow(ConflictException);
    expect(() => assertValidTransition('needs_review', 'approved')).not.toThrow();
    expect(() => assertValidTransition('completed', 'approved')).not.toThrow();
  });

  it('rejects comma-formatted money like "1,200.50" and non-ISO dates in PatchExtractionDto', async () => {
    const dto = plainToInstance(PatchExtractionDto, {
      total: '1,200.50',
      invoice_date: '12/05/2025',
      currency: 'US',
    });
    const errors = await validate(dto);
    const props = errors.map((e) => e.property);
    expect(props).toContain('total');
    expect(props).toContain('invoice_date');
    expect(props).toContain('currency');
  });

  it('accepts strict decimal strings and ISO dates in PatchExtractionDto', async () => {
    const dto = plainToInstance(PatchExtractionDto, {
      total: '1200.50',
      invoice_date: '2025-05-12',
      currency: 'USD',
      expectedVersion: 1,
    });
    const errors = await validate(dto);
    expect(errors).toHaveLength(0);
  });
});
