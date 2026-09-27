import { secretMatches } from './auth.ts';

describe('secretMatches', () => {
  it('accepts the exact secret', () => {
    expect(secretMatches('s3cr3t-value', 's3cr3t-value')).toBe(true);
  });

  it('rejects a different secret of the same length', () => {
    expect(secretMatches('s3cr3t-valuF', 's3cr3t-value')).toBe(false);
  });

  it('rejects a prefix of the secret', () => {
    expect(secretMatches('s3cr3t', 's3cr3t-value')).toBe(false);
  });

  it('rejects a missing header', () => {
    expect(secretMatches(null, 's3cr3t-value')).toBe(false);
  });

  it('rejects everything when no secret is configured', () => {
    expect(secretMatches('anything', null)).toBe(false);
    expect(secretMatches('', '')).toBe(false);
    expect(secretMatches(null, null)).toBe(false);
  });
});
