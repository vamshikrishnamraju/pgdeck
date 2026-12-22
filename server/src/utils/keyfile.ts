import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function resolveEncryptionSecret(explicitSecret: string | undefined, dbPath: string): string {
  if (explicitSecret && explicitSecret.trim().length > 0) {
    return explicitSecret.trim();
  }
  if (process.env.PGDECK_SECRET && process.env.PGDECK_SECRET.trim().length > 0) {
    return process.env.PGDECK_SECRET.trim();
  }
  if (dbPath === ':memory:') {
    return crypto.randomBytes(32).toString('base64url');
  }

  const keyDir = path.dirname(path.resolve(dbPath));
  const keyFile = path.join(keyDir, '.pgdeck.key');

  if (fs.existsSync(keyFile)) {
    const existing = fs.readFileSync(keyFile, 'utf8').trim();
    if (existing.length >= 32) {
      return existing;
    }
  }

  fs.mkdirSync(keyDir, { recursive: true });
  const generated = crypto.randomBytes(32).toString('base64url');
  fs.writeFileSync(keyFile, generated, { mode: 0o600, encoding: 'utf8' });
  try {
    fs.chmodSync(keyFile, 0o600);
  } catch {
    // Windows filesystems ignore POSIX mode bits
  }
  return generated;
}
