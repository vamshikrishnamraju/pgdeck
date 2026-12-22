import { describe, it, expect } from 'vitest';
import { encryptSecret, decryptSecret, deriveKey, hashSecret, verifySecret } from '../src/utils/crypto.js';

describe('crypto utilities', () => {
  it('encrypts and decrypts connection passwords using AES-256-GCM', () => {
    const key = deriveKey('test-master-secret');
    const plain = 's3cr3t!P@ssword#2026';
    const encrypted = encryptSecret(plain, key);

    expect(encrypted).not.toContain(plain);
    expect(encrypted.split(':')).toHaveLength(3); // iv:tag:ciphertext
    expect(decryptSecret(encrypted, key)).toBe(plain);
  });

  it('produces unique ciphertexts for identical plaintexts (random IV)', () => {
    const key = deriveKey('test-master-secret');
    const a = encryptSecret('same-password', key);
    const b = encryptSecret('same-password', key);
    expect(a).not.toBe(b);
    expect(decryptSecret(a, key)).toBe('same-password');
    expect(decryptSecret(b, key)).toBe('same-password');
  });

  it('handles empty password cleanly', () => {
    const key = deriveKey('test-master-secret');
    const encrypted = encryptSecret('', key);
    expect(decryptSecret(encrypted, key)).toBe('');
  });

  it('fails decryption with wrong key or tampered payload', () => {
    const keyA = deriveKey('secret-a');
    const keyB = deriveKey('secret-b');
    const encrypted = encryptSecret('top-secret', keyA);

    expect(() => decryptSecret(encrypted, keyB)).toThrow();
    const tampered = encrypted.slice(0, -2) + (encrypted.endsWith('aa') ? 'bb' : 'aa');
    expect(() => decryptSecret(tampered, keyA)).toThrow();
  });

  it('hashes and verifies profile PINs/passwords with scrypt', () => {
    const hashed = hashSecret('4829');
    expect(hashed).not.toBe('4829');
    expect(verifySecret('4829', hashed)).toBe(true);
    expect(verifySecret('0000', hashed)).toBe(false);
  });
});
