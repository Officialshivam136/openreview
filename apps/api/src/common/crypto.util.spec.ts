import {
  buildOtpAuthUri,
  decryptAesGcm,
  encryptAesGcm,
  generateBase32Secret,
  generateTotpCode,
  hashPassword,
  sha256Hex,
  slugify,
  verifyPassword,
  verifyTotpCode,
} from './crypto.util';

describe('crypto.util', () => {
  it('hashes and verifies passwords with scrypt and random salt', () => {
    const hash1 = hashPassword('StrongPass!2026');
    const hash2 = hashPassword('StrongPass!2026');
    expect(hash1).not.toEqual(hash2);
    expect(verifyPassword('StrongPass!2026', hash1)).toBe(true);
    expect(verifyPassword('WrongPass!2026', hash1)).toBe(false);
    expect(verifyPassword('StrongPass!2026', 'malformed')).toBe(false);
  });

  it('encrypts and decrypts payloads with AES-256-GCM', () => {
    const key = Buffer.alloc(32, 7);
    const ciphertext = encryptAesGcm('secret-location-or-totp-payload', key);
    expect(ciphertext).not.toContain('secret-location');
    expect(decryptAesGcm(ciphertext, key)).toBe('secret-location-or-totp-payload');
    const wrongKey = Buffer.alloc(32, 9);
    expect(() => decryptAesGcm(ciphertext, wrongKey)).toThrow();
  });

  it('generates and verifies RFC 6238 TOTP codes with +/-1 step drift', () => {
    const secret = generateBase32Secret(20);
    const now = 1_700_000_000_000;
    const code = generateTotpCode(secret, now);
    expect(code).toMatch(/^\d{6}$/);
    expect(verifyTotpCode(secret, code, now)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 29_000)).toBe(true);
    expect(verifyTotpCode(secret, code, now + 120_000)).toBe(false);
    expect(buildOtpAuthUri('OpenReview', 'admin@openreview.local', secret)).toContain(
      'otpauth://totp/OpenReview%3Aadmin%40openreview.local',
    );
  });

  it('slugifies venue names cleanly and produces deterministic SHA-256 hashes', () => {
    expect(slugify("Amma's Café & Grill!")).toBe('amma-s-cafe-grill');
    expect(sha256Hex('abc')).toHaveLength(64);
  });
});
