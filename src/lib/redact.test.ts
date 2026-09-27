import { redact } from '@/lib/telemetry';

describe('redact', () => {
  it('strips a JWT out of a message', () => {
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    expect(redact(`request failed with ${jwt} attached`)).toBe(
      'request failed with [jwt] attached',
    );
  });

  it('strips a bearer credential', () => {
    expect(redact('401 for Bearer abc123.def-456')).toBe('401 for Bearer [redacted]');
  });

  it('strips credentials out of query strings but keeps the parameter name', () => {
    expect(redact('GET /verify?token=9f8e7d6c&next=/home')).toBe(
      'GET /verify?token=[redacted]&next=/home',
    );
    expect(redact('https://x.test/cb?access_token=zzz')).toBe(
      'https://x.test/cb?access_token=[redacted]',
    );
  });

  it('strips an Expo push token', () => {
    expect(redact('send failed for ExponentPushToken[abc-DEF_123]')).toBe(
      'send failed for [push-token]',
    );
  });

  it('strips an email address', () => {
    expect(redact('no user for someone@example.com')).toBe('no user for [email]');
  });

  it('leaves an ordinary message alone', () => {
    const plain = 'Network request failed while loading nearby hangouts';
    expect(redact(plain)).toBe(plain);
  });
});
