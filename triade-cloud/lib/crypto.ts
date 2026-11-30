import 'server-only';
import crypto from 'node:crypto';

// Chiffrement des clés API et jetons des utilisateurs : AES-256-GCM.
// Format stocké : v1.<iv base64>.<tag base64>.<chiffré base64>

function key(): Buffer {
  const raw = process.env.TRIADE_ENCRYPTION_KEY;
  if (!raw) throw new Error('TRIADE_ENCRYPTION_KEY manquante.');
  const buf = Buffer.from(raw, 'base64');
  if (buf.length !== 32) throw new Error('TRIADE_ENCRYPTION_KEY doit faire 32 octets (base64).');
  return buf;
}

export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join('.');
}

export function decrypt(payload: string): string {
  const [v, iv, tag, data] = payload.split('.');
  if (v !== 'v1') throw new Error('Format de secret inconnu.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
}

export function mask(value: string): string {
  return value.length <= 8 ? '••••' : `${value.slice(0, 4)}…${value.slice(-4)}`;
}
