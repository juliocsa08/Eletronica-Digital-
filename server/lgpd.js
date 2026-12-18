import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KEY_FILE = path.join(__dirname, '.lgpd-key');

function getMasterKey() {
  if (process.env.LGPD_SECRET) {
    return crypto.createHash('sha256').update(process.env.LGPD_SECRET).digest();
  }
  if (fs.existsSync(KEY_FILE)) {
    const hex = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (hex.length === 64) {
      return Buffer.from(hex, 'hex');
    }
  }
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(KEY_FILE, generated.toString('hex'), { mode: 0o600 });
  return generated;
}

const MASTER_KEY = getMasterKey();

export function normalizeDigits(value = '') {
  return String(value).replace(/\D/g, '');
}

export function formatCpf(cpf = '') {
  const digits = normalizeDigits(cpf);
  if (digits.length !== 11) return cpf || '';
  return digits.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

export function maskCpf(cpf = '') {
  const digits = normalizeDigits(cpf);
  if (!digits) return '';
  if (digits.length !== 11) return '***';
  return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

export function maskEmail(email = '') {
  if (!email || !email.includes('@')) return '';
  const [user, domain] = email.split('@');
  const visible = user.slice(0, Math.min(2, user.length));
  return `${visible}***@${domain}`;
}

export function hashCpfForLookup(cpf = '') {
  const digits = normalizeDigits(cpf);
  if (!digits) return '';
  return crypto.createHmac('sha256', MASTER_KEY).update(digits).digest('hex');
}

export function encryptSensitive(plainText = '') {
  const text = String(plainText || '').trim();
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(payload = '') {
  if (!payload || !payload.includes(':')) return payload || '';
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      MASTER_KEY,
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function formatCustomerForUser(row, canViewFullCpf = false) {
  if (!row) return null;
  const plainCpf = row.anonymized ? '' : decryptSensitive(row.cpf_encrypted);
  const formattedCpf = row.anonymized ? 'ANONIMIZADO' : formatCpf(plainCpf);
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    cpf: canViewFullCpf ? formattedCpf : (row.anonymized ? 'ANONIMIZADO' : maskCpf(plainCpf)),
    cpf_masked: row.anonymized ? 'ANONIMIZADO' : maskCpf(plainCpf),
    cpf_is_masked: !canViewFullCpf && !row.anonymized && Boolean(plainCpf),
    address: row.address || '',
    email: row.email || '',
    lgpd_consent: Boolean(row.lgpd_consent),
    lgpd_consent_at: row.lgpd_consent_at || null,
    anonymized: Boolean(row.anonymized),
    notes: row.notes || '',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}
