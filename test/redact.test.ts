import { describe, expect, it } from 'vitest';
import { redact } from '../src/redact.js';

describe('redact', () => {
  it('masks secrets and passwords at any depth', () => {
    const out = redact({
      data: { attributes: { secret: 's3', url: 'https://x' } },
      newPassword: 'a',
      currentPassword: 'b',
      password: 'c',
    });
    expect(out).toEqual({
      data: { attributes: { secret: '<redacted>', url: 'https://x' } },
      newPassword: '<redacted>',
      currentPassword: '<redacted>',
      password: '<redacted>',
    });
  });

  it('shows base64 blobs as a byte count', () => {
    const b64 = Buffer.from('x'.repeat(30)).toString('base64');
    const out = redact({
      configurationProfile: b64,
      serverCertificate: { name: 'a.pem', data: b64 },
    }) as Record<string, unknown>;
    expect(out.configurationProfile).toBe('<redacted 30 bytes>');
    expect(out.serverCertificate).toEqual({ name: 'a.pem', data: '<redacted 30 bytes>' });
  });

  it('masks any long base64-looking string and walks arrays', () => {
    const blob = Buffer.alloc(600, 7).toString('base64');
    expect(redact({ list: [{ x: blob }, 'short'] })).toEqual({
      list: [{ x: '<redacted 600 bytes>' }, 'short'],
    });
  });

  it('does not mutate its input and keeps plain values', () => {
    const input = { password: 'p', n: 1, ok: true, nil: null, s: 'text' };
    const out = redact(input);
    expect(input.password).toBe('p');
    expect(out).toEqual({ password: '<redacted>', n: 1, ok: true, nil: null, s: 'text' });
  });
});
