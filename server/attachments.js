import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ATTACHMENTS_DIR = path.join(__dirname, 'data', 'attachments');

const MIME_EXT = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'text/html': 'html',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/zip': 'zip',
};

export function newAttachmentId() {
  return `att-${randomBytes(6).toString('hex')}`;
}

function safeExtension(filename, contentType) {
  const fromName = path.extname(String(filename || '')).slice(1).toLowerCase();
  if (/^[a-z0-9]{1,8}$/.test(fromName)) return fromName;
  return MIME_EXT[String(contentType || '').toLowerCase()] || 'bin';
}

/** Persist an attachment buffer under data/attachments/<emailId>/ and return its relative stored name. */
export function saveAttachmentBuffer({ emailId, attachmentId, filename, contentType, buffer }) {
  if (!buffer || !buffer.length) return null;
  const safeEmailId = String(emailId).replace(/[^a-zA-Z0-9_-]/g, '');
  const safeAttId = String(attachmentId).replace(/[^a-zA-Z0-9_-]/g, '');
  const rel = `${safeEmailId}/${safeAttId}.${safeExtension(filename, contentType)}`;
  const full = path.join(ATTACHMENTS_DIR, safeEmailId, `${safeAttId}.${safeExtension(filename, contentType)}`);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, buffer);
  return rel.replace(/\\/g, '/');
}

export function resolveAttachmentPath(storedName) {
  if (!storedName) return null;
  const normalized = String(storedName).replace(/\\/g, '/');
  if (normalized.includes('..') || path.isAbsolute(normalized)) return null;
  const full = path.resolve(ATTACHMENTS_DIR, normalized);
  const root = path.resolve(ATTACHMENTS_DIR) + path.sep;
  if (!full.startsWith(root)) return null;
  return full;
}

export function attachmentExists(storedName) {
  const full = resolveAttachmentPath(storedName);
  if (!full) return false;
  try {
    return fs.statSync(full).isFile();
  } catch {
    return false;
  }
}

export function readAttachmentBuffer(storedName) {
  const full = resolveAttachmentPath(storedName);
  if (!full) return null;
  try {
    return fs.readFileSync(full);
  } catch {
    return null;
  }
}
