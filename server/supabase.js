import crypto from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 12000;

function trimSlash(v) {
  return String(v || '').trim().replace(/\/+$/, '');
}

export function getSupabaseConfig(config = {}) {
  const envUrl = trimSlash(process.env.SUPABASE_URL || process.env.BOITEMAIL_SUPABASE_URL || '');
  const envKey = String(process.env.SUPABASE_ANON_KEY || process.env.BOITEMAIL_SUPABASE_ANON_KEY || '').trim();
  const envAdmin = String(process.env.BOITEMAIL_ADMIN_EMAIL || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const cfg = config?.supabase && typeof config.supabase === 'object' ? config.supabase : {};
  const url = trimSlash(cfg.url || envUrl);
  const anonKey = String(cfg.anonKey || envKey).trim();
  const adminEmail = String(cfg.adminEmail || envAdmin).trim().toLowerCase();
  return { url, anonKey, adminEmail, enabled: Boolean(url && anonKey) };
}

export function isSupabaseEnabled(config = {}) {
  return getSupabaseConfig(config).enabled;
}

async function supabaseFetch(config, pathname, { method = 'GET', headers = {}, body, prefer } = {}) {
  const { url, anonKey } = getSupabaseConfig(config);
  if (!url || !anonKey) throw new Error('Supabase غير مُعد. أضف SUPABASE_URL و SUPABASE_ANON_KEY.');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);
  try {
    const res = await fetch(`${url}${pathname}`, {
      method,
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${anonKey}`,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(prefer ? { Prefer: prefer } : {}),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    if (!res.ok) {
      const msg = (data && (data.message || data.error_description || data.error || data.msg)) || text || `HTTP ${res.status}`;
      const err = new Error(String(msg));
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expected] = parts;
  const actual = crypto.scryptSync(String(password), salt, 64).toString('hex');
  const a = Buffer.from(actual, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function makePasswordHash(password) {
  return hashPassword(String(password));
}

export function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

export function normalizePhone(phone) {
  return String(phone || '').trim().replace(/[^\d+]/g, '');
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name || '',
    email: row.email || '',
    phone: row.phone || '',
    status: row.status || 'pending',
    isAdmin: Boolean(row.is_admin),
    createdAt: row.created_at || null,
    approvedAt: row.approved_at || null,
  };
}

export async function findUserByEmail(config, email) {
  const e = normalizeEmail(email);
  if (!e) return null;
  const rows = await supabaseFetch(config, `/rest/v1/app_users?select=*&email=eq.${encodeURIComponent(e)}&limit=1`);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export async function findUserById(config, id) {
  if (!id) return null;
  const rows = await supabaseFetch(config, `/rest/v1/app_users?select=*&id=eq.${encodeURIComponent(id)}&limit=1`);
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

export async function createUser(config, { name, email, phone, password }) {
  const adminEmail = getSupabaseConfig(config).adminEmail;
  const normalizedEmail = normalizeEmail(email);
  const row = {
    name: String(name || '').trim().slice(0, 120),
    email: normalizedEmail,
    phone: normalizePhone(phone).slice(0, 40),
    password_hash: makePasswordHash(password),
    status: adminEmail && normalizedEmail === adminEmail ? 'approved' : 'pending',
    is_admin: Boolean(adminEmail && normalizedEmail === adminEmail),
    approved_at: adminEmail && normalizedEmail === adminEmail ? new Date().toISOString() : null,
  };
  const data = await supabaseFetch(config, '/rest/v1/app_users', {
    method: 'POST',
    prefer: 'return=representation',
    body: row,
  });
  return Array.isArray(data) ? data[0] : data;
}

export async function listUsers(config) {
  const data = await supabaseFetch(config, '/rest/v1/app_users?select=id,name,email,phone,status,is_admin,created_at,approved_at&order=created_at.desc');
  return Array.isArray(data) ? data : [];
}

export async function setUserStatus(config, id, status) {
  const patch = {
    status,
    approved_at: status === 'approved' ? new Date().toISOString() : null,
  };
  const data = await supabaseFetch(config, `/rest/v1/app_users?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    prefer: 'return=representation',
    body: patch,
  });
  return Array.isArray(data) ? data[0] : data;
}

export async function deleteUser(config, id) {
  await supabaseFetch(config, `/rest/v1/app_users?id=eq.${encodeURIComponent(id)}`, {
    method: 'DELETE',
    prefer: 'return=minimal',
  });
  return true;
}
