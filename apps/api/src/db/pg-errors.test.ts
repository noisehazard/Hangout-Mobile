import { describe, expect, it } from 'vitest';
import { toEnvelope } from '../common/http-exception.filter';
import { mapPgError, UserError } from './pg-errors';

describe('mapPgError', () => {
  it('turns a P0001 (also when wrapped in a cause) into UserError with the verbatim message', () => {
    const pg = Object.assign(new Error('Verify your email first.'), { code: 'P0001' });
    const direct = mapPgError(pg);
    const wrapped = mapPgError(Object.assign(new Error('Failed query: ...'), { cause: pg }));
    for (const e of [direct, wrapped]) {
      expect(e).toBeInstanceOf(UserError);
      expect((e as Error).message).toBe('Verify your email first.');
    }
  });

  it('leaves other errors untouched', () => {
    const other = Object.assign(new Error('permission denied'), { code: '42501' });
    expect(mapPgError(other)).toBe(other);
    const plain = new Error('boom');
    expect(mapPgError(plain)).toBe(plain);
  });
});

describe('error filter', () => {
  it('maps UserError to 400 user_error with the message verbatim', () => {
    expect(toEnvelope(new UserError('Verify your email first.'))).toEqual({
      status: 400,
      body: { error: { code: 'user_error', message: 'Verify your email first.' } },
    });
  });
});
