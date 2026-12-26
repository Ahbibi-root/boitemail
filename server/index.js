import express from 'express';
import { publicWhatsAppSettings, runWhatsAppSweep, maybeNotifyEmail, sendWhatsAppTest, applyWhatsAppSettings } from './whatsapp.js';
import { publicLinkedStatus, startWhatsAppLinked, logoutWhatsAppLinked, initWhatsAppLinked } from './whatsappLinked.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  DATA_DIR,
  loadDb,
  saveDb,
  loadConfig,
  saveConfig,
  mailboxDefaults,
  newId,
  nowIso,
  loadUsers,
  saveUsers,
  getLocalPassword,
} from './store.js';
import {
  CATEGORY_IDS,
  CATEGORY_LABELS,
  PRIORITY_LABELS,
  TONE_IDS,
  PRIORITY_IDS,
} from './constants.js';
import {
  analyzeLocally,
  summarizeAttachmentLocally,
  buildLocalDraft,
  renderTemplate,
  formatArabicDate,
  deriveCompany,
} from './analysis.js';
import {
  analyzeWithAI,
  draftWithAI,
  summarizeAttachmentWithAI,
  testProvider,
  PROVIDER_DEFAULTS,
} from './ai.js';
import {
  testGmailConnection,
  fetchRecentAndUnread,
  selectRecordsToImport,
  sendViaGmail,
} from './mail.js';
import {
  buildGoogleAuthUrl,
  createPkcePair,
  randomOAuthState,
  googleRedirectUri,
  exchangeGoogleCode,
  refreshGoogleAccessToken,
  fetchGoogleUserEmail,
  emailFromIdToken,
  revokeGoogleToken,
} from './googleOAuth.js';
import {
  saveAttachmentBuffer,
  readAttachmentBuffer,
  attachmentExists,
  newAttachmentId,
} from './attachments.js';
import { extractAttachmentText, MAX_EXTRACT_CHARS } from './extract.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT, 'dist');
const PUBLIC_DIR = path.join(ROOT, 'public');

const PORT = Number(process.env.PORT) || 8787;
const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const HOST = process.env.HOST || '127.0.0.1';

function readLocalPassword() {
  return getLocalPassword();
}

const APP_PASSWORD_LEGACY = process.env.APP_PASSWORD || readLocalPassword() || '';

function normalizeEmail(email) { return String(email || '').trim().toLowerCase(); }
function normalizePhone(phone) { return String(phone || '').trim().replace(/[^\d+]/g, ''); }


function getSupabaseConfig(config = {}) {
  const cfg = config?.supabase && typeof config.supabase === 'object' ? config.supabase : {};
  return { url: String(cfg.url||''), anonKey: String(cfg.anonKey||''), adminEmail: String(cfg.adminEmail||''), enabled: false };
}
function isSupabaseEnabled() { return false; }
function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest();
}

/* ---------------------------------- Auth --------------------------------- */

function getSessionSecret() {
  const file = path.join(DATA_DIR, '.session-secret');
  try {
    if (fs.existsSync(file)) {
      const v = fs.readFileSync(file, 'utf8').trim();
      if (v) return v;
    }
  } catch {}
  const secret = crypto.randomBytes(32).toString('hex');
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(file, secret, { encoding: 'utf8', mode: 0o600 });
  } catch (err) {
    console.warn('[auth] could not persist session secret:', err?.message);
  }
  return secret;
}

const SESSION_SECRET = getSessionSecret();
const SESSION_MAX_AGE_MS = 30 * 24 * 3600 * 1000;
const SESSION_COOKIE = 'mizan_session';

function sessionSignature(payload) {
  return crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
}

function createSessionToken(user) {
  const payloadObj = {
    exp: Date.now() + SESSION_MAX_AGE_MS,
    uid: user?.id || '',
    email: normalizeEmail(user?.email || ''),
    role: user?.isAdmin ? 'admin' : 'user',
    mode: user?.mode || (isSupabaseEnabled(loadConfig()) ? 'supabase' : 'local'),
    nonce: crypto.randomBytes(8).toString('hex'),
  };
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  return payload + '.' + sessionSignature(payload);
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const payload = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = sessionSignature(payload);
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!Number.isFinite(data.exp) || data.exp <= Date.now()) return null;
    return data;
  } catch {
    // legacy token format: "<exp>.<nonce>.<sig>"
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const legacyPayload = parts[0] + '.' + parts[1];
    if (!APP_PASSWORD_LEGACY) return null;
    const legacyExpected = crypto.createHmac('sha256', SESSION_SECRET).update(legacyPayload + ':' + sha256(APP_PASSWORD_LEGACY).toString('hex')).digest('base64url');
    const la = Buffer.from(parts[2], 'utf8');
    const lb = Buffer.from(legacyExpected, 'utf8');
    if (la.length !== lb.length || !crypto.timingSafeEqual(la, lb)) return null;
    const exp = Number(parts[0]);
    if (!Number.isFinite(exp) || exp <= Date.now()) return null;
    return { exp, uid: 'legacy', email: '', role: 'admin', mode: 'legacy' };
  }
}

function parseCookies(header) {
  const out = {};
  for (const chunk of String(header || '').split(';')) {
    const idx = chunk.indexOf('=');
    if (idx === -1) continue;
    const key = chunk.slice(0, idx).trim();
    const val = chunk.slice(idx + 1).trim();
    if (key) {
      try { out[key] = decodeURIComponent(val); } catch { out[key] = val; }
    }
  }
  return out;
}

function setSessionCookie(res, token, secure = false) {
  res.setHeader(
    'Set-Cookie',
    SESSION_COOKIE + '=' + encodeURIComponent(token) + '; HttpOnly; Path=/; SameSite=Strict; Max-Age=' + Math.floor(SESSION_MAX_AGE_MS / 1000) + (secure ? '; Secure' : ''),
  );
}

function clearSessionCookie(res, secure = false) {
  res.setHeader('Set-Cookie', SESSION_COOKIE + '=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0' + (secure ? '; Secure' : ''));
}

function getSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  return verifySessionToken(cookies[SESSION_COOKIE]);
}

function isAuthed(req) {
  return Boolean(getSession(req));
}

function localUsers() {
  return loadUsers();
}
function saveLocalUsers(users) { saveUsers(users); }

function publicLocalUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    name: u.name || '',
    email: u.email || '',
    phone: u.phone || '',
    status: u.status || 'pending',
    isAdmin: Boolean(u.isAdmin),
    createdAt: u.createdAt || null,
    approvedAt: u.approvedAt || null,
  };
}

function findLocalUserByEmail(email) {
  const e = normalizeEmail(email);
  return localUsers().find((u) => normalizeEmail(u.email) === e) || null;
}
function findLocalUserById(id) {
  return localUsers().find((u) => u.id === id) || null;
}

async function resolveSessionUser(req) {
  const session = getSession(req);
  if (!session) return null;
  if (session.mode === 'legacy') {
    return { id: 'legacy', name: 'المسؤول', email: '', phone: '', status: 'approved', isAdmin: true, mode: 'legacy' };
  }
  const config = loadConfig();
  if (session.mode === 'supabase' && isSupabaseEnabled(config)) {
    try {
      const row = await findUserById(config, session.uid);
      if (!row) return null;
      return { ...publicUser(row), mode: 'supabase' };
    } catch (err) {
      console.warn('[auth] supabase session resolve failed:', err?.message);
      return null;
    }
  }
  // local mode
  const local = findLocalUserById(session.uid);
  if (!local) return null;
  return { ...publicLocalUser(local), mode: 'local' };
}

async function requireAuth(req, res, next) {
  try {
    const user = await resolveSessionUser(req);
    if (!user) {
      // fallback: simple password session (legacy token) or no-user session
      const session = getSession(req);
      if (session) { req.user = { id: 'local-admin', name: 'المسؤول', email: '', phone: '', status: 'approved', isAdmin: true, mode: 'local' }; return next(); }
      return res.status(401).json({ error: 'يجب تسجيل الدخول أولاً.' });
    }
    req.user = user;
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'تعذر التحقق من الجلسة.' });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.isAdmin) return next();
  return res.status(403).json({ error: 'هذه العملية مخصّصة للمسؤول فقط.' });
}

// Very small in-memory brute-force guard for the login endpoint.
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

function loginBlocked(ip) {
  const rec = loginAttempts.get(ip);
  if (!rec) return false;
  if (Date.now() > rec.resetAt) {
    loginAttempts.delete(ip);
    return false;
  }
  return rec.count >= LOGIN_MAX_ATTEMPTS;
}

function recordLoginFailure(ip) {
  const rec = loginAttempts.get(ip);
  if (!rec || Date.now() > rec.resetAt) {
    loginAttempts.set(ip, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
  } else {
    rec.count += 1;
  }
}

/* -------------------------------------------------------------------------- */
/*                            Serializers / helpers                           */
/* -------------------------------------------------------------------------- */

function maskSecret(secret) {
  const s = String(secret || '');
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 3)}••••••${s.slice(-4)}`;
}

function publicAttachment(att) {
  return {
    id: att.id,
    filename: att.filename,
    size: att.size || 0,
    contentType: att.contentType || 'application/octet-stream',
    hasContent: Boolean(att.storedName && attachmentExists(att.storedName)),
    summary: att.summary || '',
    summarySource: att.summarySource || null,
    summaryProvider: att.summaryProvider || null,
    summarizedAt: att.summarizedAt || null,
    extractedChars: att.extractedChars || 0,
    extractionMethod: att.extractionMethod || null,
    extractionWarning: att.extractionWarning || null,
    analyzedAt: att.analyzedAt || null,
  };
}

function attachmentAnalysisSummary(attachments = []) {
  const list = Array.isArray(attachments) ? attachments : [];
  return {
    total: list.length,
    analyzed: list.filter((a) => Boolean(a && a.analyzedAt)).length,
    withText: list.filter((a) => Number(a?.extractedChars || 0) >= 25).length,
  };
}

function publicEmail(email) {
  const { attachments, attachmentText, ...rest } = email;
  return {
    ...rest,
    attachments: (attachments || []).map(publicAttachment),
    attachmentAnalysis: attachmentAnalysisSummary(attachments || []),
    whatsapp: email.whatsapp || null,
  };
}

function mailboxHasCredentials(mb) {
  if (!mb) return false;
  if (mb.authType === 'oauth') return Boolean(mb.oauth?.refreshToken);
  return Boolean(mb.appPassword);
}

function publicMailbox(mb) {
  const authType = mb.authType === 'oauth' ? 'oauth' : 'appPassword';
  return {
    id: mb.id,
    email: mb.email,
    authType,
    displayName: mb.displayName || '',
    hasPassword: Boolean(mb.appPassword),
    hasOAuth: Boolean(mb.oauth?.refreshToken),
    oauthConnectedAt: mb.oauth?.connectedAt || null,
    fetchLimit: mb.fetchLimit || 20,
    autoSyncMin: mb.autoSyncMin ?? 2,
    verifiedAt: mb.verifiedAt || null,
    lastSyncAt: mb.lastSyncAt || null,
    lastAttemptAt: mb.lastAttemptAt || null,
    lastSyncError: mb.lastSyncError || null,
    lastAdded: mb.lastAdded || 0,
    createdAt: mb.createdAt || null,
    syncing: syncState.runningIds.has(mb.id),
  };
}

function publicSettings(config) {
  const providers = {};
  for (const [id, def] of Object.entries(PROVIDER_DEFAULTS)) {
    if (id === 'local') continue;
    const stored = config.ai.providers?.[id] || {};
    providers[id] = {
      model: stored.model || def.defaultModel,
      baseUrl: stored.baseUrl || '',
      hasKey: Boolean(stored.apiKey),
      keyHint: maskSecret(stored.apiKey),
    };
  }
  return {
    mailboxes: (config.mailboxes || []).map(publicMailbox),
    googleOAuth: {
      clientId: String(config.googleOAuth?.clientId || ''),
      hasClientSecret: Boolean(config.googleOAuth?.clientSecret),
      redirectUri: googleRedirectUri(),
      configured: Boolean(String(config.googleOAuth?.clientId || '').trim()),
    },
    ai: {
      activeProvider: config.ai.activeProvider || 'local',
      providers,
    },
    whatsapp: publicWhatsAppSettings(config.whatsapp),
    preferences: {
      signature: config.preferences?.signature || '',
      defaultTone: config.preferences?.defaultTone || 'formal',
      autoAnalyze: config.preferences?.autoAnalyze !== false,
    },
    supabase: {
      url: String(config.supabase?.url || ''),
      hasAnonKey: Boolean(String(config.supabase?.anonKey || '').trim()),
      anonKeyHint: maskSecret(config.supabase?.anonKey || ''),
      adminEmail: String(config.supabase?.adminEmail || ''),
      enabled: isSupabaseEnabled(config),
    },
  };
}

function recentNotifications(limit = 40) {
  const db = loadDb();
  return (db.notifications || []).slice(-limit).reverse();
}

function providerCatalog() {
  return Object.values(PROVIDER_DEFAULTS).map((def) => ({
    id: def.id,
    name: def.name,
    nameEn: def.nameEn,
    kind: def.kind,
    free: def.free,
    needsKey: def.needsKey,
    defaultModel: def.defaultModel,
    models: def.models,
    defaultBaseUrl: def.baseUrl,
    description: def.description,
    note: def.note,
    keyUrl: def.keyUrl,
  }));
}

function sortedEmails() {
  return loadDb()
    .emails.slice()
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .map(publicEmail);
}

function sortedArchive() {
  return loadDb()
    .archive.slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

function normalizeMsgId(id) {
  return String(id || '').trim().toLowerCase();
}

function validateAiBaseUrl(baseUrl) {
  if (!baseUrl) return '';
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error('عنوان الخدمة (Base URL) غير صالح.');
  }
  const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('عنوان الخدمة يجب أن يبدأ بـ https:// (أو http:// لمزود محلي).');
  }
  if (url.protocol === 'http:' && !localHosts.has(url.hostname)) {
    throw new Error('لأسباب أمنية، يجب أن يستعمل عنوان المزود السحابي بروتوكول HTTPS.');
  }
  return baseUrl.replace(/\/+$/, '');
}

/* -------------------------------------------------------------------------- */
/*                             Gmail sync engine                              */
/* -------------------------------------------------------------------------- */

const syncState = {
  runningIds: new Set(),
  runningAll: false,
  schedulerBusy: false,
};

function buildSyncStatus() {
  const config = loadConfig();
  const mailboxStatus = {};
  for (const mb of config.mailboxes) {
    mailboxStatus[mb.id] = {
      running: syncState.runningIds.has(mb.id),
      lastSyncAt: mb.lastSyncAt || null,
      lastAttemptAt: mb.lastAttemptAt || null,
      lastSyncError: mb.lastSyncError || null,
      lastAdded: mb.lastAdded || 0,
    };
  }
  return {
    running: syncState.runningAll || syncState.runningIds.size > 0,
    runningAll: syncState.runningAll,
    runningIds: [...syncState.runningIds],
    mailboxes: mailboxStatus,
    autoSyncEnabled: config.mailboxes.some((mb) => Number(mb.autoSyncMin) > 0 && mailboxHasCredentials(mb)),
    serverTime: nowIso(),
  };
}

/* -------------------------------------------------------------------------- */
/*                     WhatsApp alert queue (serialized)                          */
/* -------------------------------------------------------------------------- */

let whatsappChain = Promise.resolve();

function withWhatsAppLock(fn) {
  const task = whatsappChain.then(fn, fn);
  whatsappChain = task.then(
    () => undefined,
    () => undefined,
  );
  return task;
}

function compactSweep(sweep) {
  if (!sweep) return null;
  if (sweep.skipped) return { skipped: true, processed: [] };
  return {
    ok: sweep.ok,
    sent: sweep.sent || 0,
    simulated: sweep.simulated || 0,
    failed: sweep.failed || 0,
    remaining: sweep.remaining || 0,
    processed: (sweep.processed || []).map((p) => ({
      emailId: p.emailId,
      subject: p.subject,
      status: p.status,
      channel: p.channel,
      simulated: Boolean(p.simulated),
      error: p.error || null,
      notificationId: p.notificationId || null,
      to: p.to || null,
    })),
  };
}

function sweepWhatsApp(trigger, options = {}) {
  return withWhatsAppLock(async () => {
    const result = await runWhatsAppSweep(loadDb(), { trigger, ...options });
    if (result && Array.isArray(result.processed) && result.processed.length) saveDb();
    return compactSweep(result);
  }).catch((err) => {
    console.warn('[whatsapp] تعذر تنفيذ فحص الإشعارات:', err?.message);
    return null;
  });
}

function notifyEmailById(emailId, { trigger = 'manual', force = false } = {}) {
  return withWhatsAppLock(async () => {
    const db = loadDb();
    const config = loadConfig();
    const email = db.emails.find((e) => e.id === emailId);
    if (!email) return null;
    const result = await maybeNotifyEmail(email, { trigger, force, db, config });
    saveDb();
    return { result, email: publicEmail(email) };
  });
}

function buildAttachmentText(attachments = []) {
  return (Array.isArray(attachments) ? attachments : [])
    .map((att) => {
      const text = String(att?.extractedText || '').trim();
      if (text.length < 15) return '';
      return `— مرفق: ${att.filename || 'مرفق'} —\n${text}`;
    })
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 30000);
}

/**
 * Extract text from an attachment buffer, store it on the attachment record,
 * and produce a local summary. OCR is used for scanned PDFs and images.
 */
async function analyzeAttachmentRecord(att, buffer, meta = {}) {
  if (!att || !buffer || !buffer.length) return att;
  if (att.analyzedAt && att.extractionMethod) return att;
  let extraction;
  try {
    extraction = await extractAttachmentText({ filename: att.filename, contentType: att.contentType, buffer });
  } catch (err) {
    extraction = { text: '', method: 'none', warning: `تعذر استخراج نص المرفق: ${err?.message || 'خطأ غير معروف'}` };
  }
  const text = String(extraction?.text || '').slice(0, MAX_EXTRACT_CHARS);
  att.extractedText = text;
  att.extractedChars = text.length;
  att.extractionMethod = extraction?.method || 'none';
  att.extractionWarning = extraction?.warning || null;
  att.analyzedAt = nowIso();
  // Keep an existing AI summary if there is one; local extraction only fills it in.
  if (text.length >= 25 && !(att.summary && att.summarySource === 'ai')) {
    try {
      att.summary = summarizeAttachmentLocally({
        filename: att.filename,
        contentType: att.contentType,
        text,
        email: meta,
      });
      att.summarySource = 'local';
      att.summaryProvider = null;
      att.summarizedAt = nowIso();
    } catch (err) {
      console.warn('[sync] تعذر تلخيص المرفق محليًا:', att.filename, err?.message);
    }
  }
  return att;
}

async function persistRawAttachments(emailId, rawAttachments = [], meta = {}) {
  const out = [];
  for (const raw of rawAttachments) {
    const id = newAttachmentId();
    const filename = raw.filename || 'مرفق';
    const contentType = raw.contentType || 'application/octet-stream';
    const size = raw.size || raw.content?.length || 0;
    let storedName = null;
    if (raw.content && raw.content.length && size <= MAX_ATTACHMENT_BYTES) {
      try {
        storedName = saveAttachmentBuffer({
          emailId,
          attachmentId: id,
          filename,
          contentType,
          buffer: raw.content,
        });
      } catch (err) {
        console.warn('[sync] تعذر تخزين المرفق:', filename, err?.message);
      }
    }
    const att = {
      id,
      filename,
      size,
      contentType,
      storedName,
      hasContent: Boolean(storedName),
      summary: '',
      summarySource: null,
      summaryProvider: null,
      summarizedAt: null,
      extractedText: '',
      extractedChars: 0,
      extractionMethod: null,
      extractionWarning: null,
      analyzedAt: null,
    };
    if (raw.content && raw.content.length && size <= MAX_ATTACHMENT_BYTES) {
      try {
        await analyzeAttachmentRecord(att, raw.content, meta);
      } catch (err) {
        console.warn('[sync] تعذر تحليل المرفق:', filename, err?.message);
      }
    }
    out.push(att);
  }
  return out;
}

function isSuppressedMail(db, mailboxId, rec) {
  const list = Array.isArray(db.suppressedMailKeys) ? db.suppressedMailKeys : [];
  if (!list.length) return false;
  const msg = normalizeMsgId(rec.messageId);
  const uidKey = rec.uid ? `uid:${mailboxId}:${rec.uid}` : '';
  return list.includes(msg) || (uidKey && list.includes(uidKey));
}

function suppressMailRecord(db, email) {
  if (!Array.isArray(db.suppressedMailKeys)) db.suppressedMailKeys = [];
  const keys = [];
  const msg = normalizeMsgId(email.messageId);
  if (msg) keys.push(msg);
  if (email.mailboxId && email.gmailUid) keys.push(`uid:${email.mailboxId}:${email.gmailUid}`);
  for (const k of keys) {
    if (k && !db.suppressedMailKeys.includes(k)) db.suppressedMailKeys.push(k);
  }
  // keep bounded
  if (db.suppressedMailKeys.length > 5000) db.suppressedMailKeys = db.suppressedMailKeys.slice(-4000);
}

async function ingestGmailRecords(mailbox, records, lastUid) {
  const db = loadDb();
  const existingByMsg = new Map();
  const existingByUid = new Map();
  for (const e of db.emails) {
    if (e.mailboxId !== mailbox.id) continue;
    if (e.messageId) existingByMsg.set(normalizeMsgId(e.messageId), e);
    if (e.gmailUid) existingByUid.set(e.gmailUid, e);
  }

  // Reflect transitions to "read" made in Gmail since the last sync.
  let flagsChanged = false;
  for (const rec of records) {
    const existing = existingByMsg.get(normalizeMsgId(rec.messageId)) || existingByUid.get(rec.uid);
    if (!existing) continue;
    if (existing.gmailSeen === undefined) existing.gmailSeen = Boolean(rec.seen);
    if (rec.seen && existing.gmailSeen === false) {
      existing.gmailSeen = true;
      if (!existing.isRead) {
        existing.isRead = true;
        existing.updatedAt = nowIso();
        flagsChanged = true;
      }
    }
  }
  if (flagsChanged) saveDb();

  const candidates = selectRecordsToImport(records, lastUid);
  let added = 0;

  for (const rec of candidates) {
    const msgKey = normalizeMsgId(rec.messageId);
    if (existingByMsg.has(msgKey) || existingByUid.has(rec.uid)) continue;
    if (isSuppressedMail(db, mailbox.id, rec)) continue;

    const id = newId('mail');
    const date = rec.date || nowIso();
    const localDraft = {
      id,
      from: { name: rec.from?.name || rec.from?.email || 'مرسل غير معروف', email: rec.from?.email || '', role: '' },
      subject: rec.subject,
      body: rec.body,
      date,
      company: deriveCompany(rec.from),
      attachments: [],
    };
    const attachments = await persistRawAttachments(id, rec.rawAttachments || [], localDraft);
    const attachmentText = buildAttachmentText(attachments);
    const localAnalysis = analyzeLocally({ ...localDraft, attachments, attachmentText });

    const email = {
      id,
      source: 'gmail',
      mailboxId: mailbox.id,
      mailboxEmail: mailbox.email,
      mailboxLabel: mailbox.displayName || mailbox.email,
      gmailUid: rec.uid,
      messageId: rec.messageId || `<gmail-uid-${rec.uid}@mizan.local>`,
      inReplyTo: rec.inReplyTo || null,
      references: rec.references || [],
      from: localDraft.from,
      to: rec.to || [],
      cc: rec.cc || [],
      subject: rec.subject,
      body: rec.body,
      date,
      receivedAt: rec.internalDate || date,
      isRead: Boolean(rec.seen),
      gmailSeen: Boolean(rec.seen),
      openedAt: null,
      isReplied: false,
      ...localAnalysis,
      attachments,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };

    // Optional cloud-AI pass for newly arrived mail.
    const latestConfig = loadConfig();
    const activeProvider = latestConfig.ai.activeProvider || 'local';
    if (activeProvider !== 'local' && latestConfig.preferences.autoAnalyze !== false) {
      try {
        const aiAnalysis = await analyzeWithAI({ ...email, attachmentText }, latestConfig, activeProvider);
        Object.assign(email, aiAnalysis);
      } catch (err) {
        console.warn('[sync] فشل التحليل بالذكاء الاصطناعي، تم الاحتفاظ بالتحليل المحلي:', err?.message);
        email.analysisWarning = 'تعذر التحليل بالذكاء الاصطناعي؛ استُعمل التحليل المحلي.';
      }
    }


    db.emails.push(email);
    existingByMsg.set(msgKey, email);
    existingByUid.set(rec.uid, email);
    added += 1;
    saveDb();
  }

  return added;
}

async function ensureEmailAttachmentsAnalyzed(email) {
  let touched = false;
  for (const att of email?.attachments || []) {
    if (!att || att.analyzedAt || !att.storedName) continue;
    const buffer = readAttachmentBuffer(att.storedName);
    if (!buffer) continue;
    try {
      await analyzeAttachmentRecord(att, buffer, email);
      touched = true;
    } catch (err) {
      console.warn('[attachments] تعذر تحليل المرفق:', att.filename, err?.message);
    }
  }
  return touched;
}

/** Analyse attachments already stored on disk for older messages, in small batches. */
let attachmentBackfillRunning = false;
async function backfillAttachmentAnalysis() {
  if (attachmentBackfillRunning) return 0;
  attachmentBackfillRunning = true;
  try {
    const db = loadDb();
    let budget = 24;
    let changed = 0;
    for (const email of [...(db.emails || [])]) {
      if (budget <= 0) break;
      const pending = (email.attachments || []).filter((a) => a && !a.analyzedAt && a.storedName && attachmentExists(a.storedName));
      if (!pending.length) continue;
      for (const att of pending) {
        if (budget <= 0) break;
        const buffer = readAttachmentBuffer(att.storedName);
        if (!buffer) continue;
        budget -= 1;
        try {
          await analyzeAttachmentRecord(att, buffer, email);
        } catch (err) {
          console.warn('[attachments] تعذر تحليل المرفق:', att.filename, err?.message);
        }
      }
      const attachmentText = buildAttachmentText(email.attachments);
      const local = analyzeLocally({ ...email, attachmentText });
      if (email.analysisSource === 'ai' && email.summary) {
        // Keep the existing AI analysis; only add attachment instructions if they were missing.
        if (!Array.isArray(email.instructions) || !email.instructions.length) {
          email.instructions = local.instructions || [];
          email.instructionsSource = local.instructionsSource || null;
        }
      } else {
        Object.assign(email, local);
      }
      email.updatedAt = nowIso();
      saveDb();
      changed += 1;
    }
    if (changed) console.log(`[attachments] تم تحليل مرفقات ${changed} رسالة محليًا.`);
    return changed;
  } finally {
    attachmentBackfillRunning = false;
  }
}

function mailboxMissingCredentialsMessage(mb) {
  return mb?.authType === 'oauth'
    ? 'ربط Google OAuth غير مكتمل لهذه العلبة. أعد الربط عبر Google من إعدادات العلبة.'
    : 'أضف كلمة مرور التطبيق لهذه العلبة أولًا.';
}

/**
 * Return IMAP/SMTP auth material for a mailbox. OAuth mailboxes get a fresh
 * access token (refreshing it with the stored refresh token when needed);
 * app-password mailboxes keep the legacy credentials path.
 */
async function mailboxMailAuth(mb, config = loadConfig()) {
  if (mb.authType === 'oauth') {
    const oauth = mb.oauth || {};
    if (oauth.accessToken && Number(oauth.expiresAt || 0) > Date.now() + 60_000) {
      return { email: mb.email, authType: 'oauth', accessToken: oauth.accessToken };
    }
    if (!oauth.refreshToken) {
      throw new Error(mailboxMissingCredentialsMessage(mb));
    }
    const clientId = String(config.googleOAuth?.clientId || '').trim();
    if (!clientId) {
      throw new Error('أضف Google OAuth Client ID من إعدادات Gmail أولًا.');
    }
    const tokens = await refreshGoogleAccessToken({
      clientId,
      clientSecret: String(config.googleOAuth?.clientSecret || ''),
      refreshToken: oauth.refreshToken,
    });
    mb.oauth = {
      ...oauth,
      accessToken: tokens.access_token,
      expiresAt: Date.now() + Math.max(60, Number(tokens.expires_in) || 3600) * 1000,
      tokenType: tokens.token_type || oauth.tokenType || 'Bearer',
      scope: tokens.scope || oauth.scope || '',
      refreshedAt: nowIso(),
      ...(tokens.refresh_token ? { refreshToken: tokens.refresh_token } : {}),
    };
    saveConfig();
    return { email: mb.email, authType: 'oauth', accessToken: mb.oauth.accessToken };
  }
  if (!mb.appPassword) {
    throw new Error(mailboxMissingCredentialsMessage(mb));
  }
  return { email: mb.email, authType: 'appPassword', appPassword: mb.appPassword };
}

async function runMailboxSync(mailboxId, { reason = 'manual' } = {}) {
  const config = loadConfig();
  const mb = config.mailboxes.find((m) => m.id === mailboxId);
  if (!mb) return { ok: false, mailboxId, error: 'علبة البريد غير موجودة.' };
  if (syncState.runningIds.has(mb.id)) {
    return { ok: false, mailboxId, skipped: true, error: 'المزامنة جارية بالفعل لهذه العلبة.' };
  }
  if (!mailboxHasCredentials(mb)) {
    return { ok: false, mailboxId, skipped: true, error: mailboxMissingCredentialsMessage(mb) };
  }

  syncState.runningIds.add(mb.id);
  const attemptedAt = nowIso();
  mb.lastAttemptAt = attemptedAt;
  saveConfig();

  const lastUid = Number(mb.lastUid || 0);
  try {
    const auth = await mailboxMailAuth(mb, config);
    const { records, maxUid } = await fetchRecentAndUnread({
      ...auth,
      limit: mb.fetchLimit,
    });
    const added = await ingestGmailRecords(mb, records, lastUid);

    // Re-read config because ingest may have taken a while (AI calls).
    const freshConfig = loadConfig();
    const freshMb = freshConfig.mailboxes.find((m) => m.id === mb.id) || mb;
    freshMb.lastUid = Math.max(lastUid, Number(maxUid) || 0);
    freshMb.lastSyncAt = nowIso();
    freshMb.lastSyncError = null;
    freshMb.lastAdded = added;
    freshMb.lastAttemptAt = attemptedAt;
    saveConfig();
    const whatsappSweep = added > 0 ? await sweepWhatsApp('sync') : null;
    return { ok: true, mailboxId: mb.id, email: mb.email, name: mb.displayName || mb.email, added, finishedAt: freshMb.lastSyncAt, reason, whatsapp: whatsappSweep };
  } catch (err) {
    const message = err?.message || 'تعذرت مزامنة علبة البريد.';
    const freshConfig = loadConfig();
    const freshMb = freshConfig.mailboxes.find((m) => m.id === mb.id);
    if (freshMb) {
      freshMb.lastSyncError = message;
      freshMb.lastAttemptAt = attemptedAt;
      freshMb.lastAdded = 0;
      saveConfig();
    }
    return { ok: false, mailboxId: mb.id, email: mb.email, name: mb.displayName || mb.email, error: message, reason };
  } finally {
    syncState.runningIds.delete(mb.id);
  }
}

async function runAllMailboxesSync({ reason = 'manual' } = {}) {
  if (syncState.runningAll) {
    return { ok: false, busy: true, error: 'عملية مزامنة شاملة جارية بالفعل.', results: [] };
  }
  const config = loadConfig();
  if (!config.mailboxes.length) {
    return { ok: false, error: 'لم تتم إضافة أي علبة بريد بعد. أضف علبة Gmail من الإعدادات.', results: [] };
  }
  syncState.runningAll = true;
  try {
    const results = [];
    for (const mb of loadConfig().mailboxes) {
      results.push(await runMailboxSync(mb.id, { reason }));
    }
    return { ok: results.some((r) => r.ok), results };
  } finally {
    syncState.runningAll = false;
  }
}

async function schedulerTick() {
  if (syncState.schedulerBusy) return;
  syncState.schedulerBusy = true;
  try {
    const config = loadConfig();
    const now = Date.now();
    for (const mb of config.mailboxes) {
      const intervalMin = Number(mb.autoSyncMin) || 0;
      if (intervalMin <= 0 || !mailboxHasCredentials(mb)) continue;
      if (syncState.runningIds.has(mb.id)) continue;
      const last = mb.lastAttemptAt ? new Date(mb.lastAttemptAt).getTime() : 0;
      if (!last || now - last >= intervalMin * 60_000 - 1000) {
        await runMailboxSync(mb.id, { reason: 'auto' });
      }
    }
    // Time-based pass: alerts whose deadline enters / leaves the 2-day window,
    // as well as mails made eligible by a manual edit, are picked up here too.
    await sweepWhatsApp('scheduler');
  } catch (err) {
    console.warn('[sync] خطأ في المجدول التلقائي:', err?.message);
  } finally {
    syncState.schedulerBusy = false;
  }
}

/* -------------------------------------------------------------------------- */
/*                                   App                                      */
/* -------------------------------------------------------------------------- */

const app = express();
app.disable('x-powered-by');
// Behind a local reverse proxy/tunnel (cloudflared, nginx) the forwarded proto/IP
// should be honored so HTTPS cookies and per-client login limits work correctly.
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Health check (unauthenticated, no sensitive data)
app.get('/api/health', (req, res) => {
  res.json({ ok: true, name: 'mizan-legal-mail', time: nowIso() });
});

/* ---------------------------------- Auth --------------------------------- */

/* ---------------------------------- Auth --------------------------------- */

function safeUserPayload(user) {
  return {
    id: user.id,
    name: user.name || '',
    email: user.email || '',
    phone: user.phone || '',
    status: user.status || 'pending',
    isAdmin: Boolean(user.isAdmin),
    mode: user.mode || 'local',
  };
}

function applyProfileToConfig(user) {
  try {
    const config = loadConfig();
    let changed = false;
    if (user?.phone && !String(config.whatsapp?.phone || '').trim()) {
      config.whatsapp = { ...(config.whatsapp || {}), phone: String(user.phone).trim() };
      changed = true;
    }
    if (changed) saveConfig();
  } catch {}
}

app.get('/api/auth/state', async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  const local = localUsers();
  res.json({
    ok: true,
    mode: supa.enabled ? 'supabase' : 'local',
    supabaseEnabled: supa.enabled,
    hasLocalUsers: local.length > 0,
    needsSetup: !supa.enabled && local.length === 0,
  });
});

app.post('/api/auth/register', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'local';
  if (loginBlocked(ip)) {
    return res.status(429).json({ error: 'محاولات كثيرة. انتظر بضع دقائق ثم أعد المحاولة.' });
  }
  const name = String(req.body?.name || '').trim().slice(0, 120);
  const email = normalizeEmail(req.body?.email);
  const phone = normalizePhone(req.body?.phone).slice(0, 40);
  const password = String(req.body?.password || '');
  if (name.length < 2) return res.status(400).json({ error: 'الاسم مطلوب.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'البريد الإلكتروني غير صالح.' });
  if (phone.length < 8) return res.status(400).json({ error: 'رقم الواتساب غير صالح.' });
  if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 8 أحرف على الأقل.' });

  const config = loadConfig();
  const supa = getSupabaseConfig(config);

  try {
    if (supa.enabled) {
      const existing = await findUserByEmail(config, email);
      if (existing) return res.status(409).json({ error: 'هذا البريد مسجّل بالفعل. سجّل الدخول.' });
      const row = await createUser(config, { name, email, phone, password });
      const user = { ...publicUser(row), mode: 'supabase' };
      // If admin (auto-approved) log in immediately, else pending.
      if (user.status === 'approved') {
        setSessionCookie(res, createSessionToken(user), req.secure);
        applyProfileToConfig(user);
        return res.json({ ok: true, pending: false, user: safeUserPayload(user) });
      }
      return res.json({ ok: true, pending: true, user: safeUserPayload(user) });
    }

    // Local mode
    const users = localUsers();
    if (users.find((u) => normalizeEmail(u.email) === email)) {
      return res.status(409).json({ error: 'هذا البريد مسجّل بالفعل. سجّل الدخول.' });
    }
    const isFirst = users.length === 0;
    const user = {
      id: newId('usr'),
      name,
      email,
      phone,
      passwordHash: makePasswordHash(password),
      status: isFirst ? 'approved' : 'pending',
      isAdmin: isFirst,
      createdAt: nowIso(),
      approvedAt: isFirst ? nowIso() : null,
    };
    users.push(user);
    saveLocalUsers(users);
    const pub = { ...publicLocalUser(user), mode: 'local' };
    if (pub.status === 'approved') {
      setSessionCookie(res, createSessionToken(pub), req.secure);
      applyProfileToConfig(pub);
      return res.json({ ok: true, pending: false, user: safeUserPayload(pub) });
    }
    return res.json({ ok: true, pending: true, user: safeUserPayload(pub) });
  } catch (err) {
    console.error('[auth] register failed:', err);
    return res.status(500).json({ error: err?.message || 'تعذر إنشاء الحساب.' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || 'local';
  if (loginBlocked(ip)) {
    return res.status(429).json({ error: 'محاولات كثيرة. انتظر بضع دقائق ثم أعد المحاولة.' });
  }
  const password = String(req.body?.password || '');
  const expected = process.env.APP_PASSWORD || readLocalPassword() || 'yahya@sadi';
  const a = sha256(password);
  const b = sha256(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) {
    recordLoginFailure(ip);
    return res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
  }
  loginAttempts.delete(ip);
  const user = { id: 'local-admin', name: 'المسؤول', email: '', phone: '', status: 'approved', isAdmin: true, mode: 'local' };
  setSessionCookie(res, createSessionToken(user), req.secure);
  return res.json({ ok: true, user: safeUserPayload(user) });
});

app.get('/api/auth/google', async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  if (!supa.enabled) return res.status(400).json({ error: 'فعّل Supabase أولاً لاستخدام تسجيل الدخول عبر Google.' });
  const redirectTo = 'http://127.0.0.1:' + PORT + '/api/auth/callback';
  const url = supa.url + '/auth/v1/authorize?provider=google&redirect_to=' + encodeURIComponent(redirectTo);
  return res.json({ ok: true, url });
});

app.get('/api/auth/callback', async (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html><body><p>جارٍ إكمال تسجيل الدخول...</p><script>
    const hash = location.hash.startsWith('#') ? location.hash.slice(1) : '';
    const p = new URLSearchParams(hash);
    const token = p.get('access_token');
    const err = p.get('error_description') || p.get('error');
    if (err) { document.body.innerText = 'فشل تسجيل الدخول: ' + err; }
    else if (!token) { document.body.innerText = 'لم يتم استلام رمز الدخول.'; }
    else { location.replace('/api/auth/callback/complete?access_token=' + encodeURIComponent(token)); }
  </script></body></html>`);
});

app.get('/api/auth/callback/complete', async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  if (!supa.enabled) return res.status(400).send('Supabase غير مفعّل');
  const accessToken = String(req.query.access_token || '');
  if (!accessToken) return res.status(400).send('access_token مفقود');
  try {
    const ures = await fetch(supa.url + '/auth/v1/user', { headers: { apikey: supa.anonKey, Authorization: 'Bearer ' + accessToken } });
    const udata = await ures.json().catch(() => null);
    if (!ures.ok || !udata?.email) return res.status(401).send('تعذر قراءة حساب Google.');
    const email = normalizeEmail(udata.email);
    const name = String(udata.user_metadata?.full_name || udata.user_metadata?.name || email.split('@')[0]).slice(0, 120);
    const phone = normalizePhone(udata.user_metadata?.phone || '');
    let row = await findUserByEmail(config, email);
    if (!row) {
      const adminEmail = supa.adminEmail;
      const isAdmin = Boolean(adminEmail && email === adminEmail);
      const created = await fetch(supa.url + '/rest/v1/app_users', {
        method: 'POST',
        headers: { apikey: supa.anonKey, Authorization: 'Bearer ' + supa.anonKey, 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ name, email, phone, password_hash: '', status: isAdmin ? 'approved' : 'pending', is_admin: isAdmin, approved_at: isAdmin ? new Date().toISOString() : null, auth_provider: 'google' }),
      });
      const cdata = await created.json().catch(() => null);
      row = Array.isArray(cdata) ? cdata[0] : cdata;
      if (!created.ok) throw new Error((cdata && (cdata.message || cdata.error)) || 'تعذر إنشاء الحساب.');
    }
    const user = { ...publicUser(row), mode: 'supabase' };
    if (user.status !== 'approved') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.end('<!doctype html><html><body style="font-family:Tahoma,Arial;direction:rtl;padding:40px"><h2>تم استلام حسابك</h2><p>حسابك (' + email + ') في انتظار مصادقة المسؤول. يمكنك إغلاق هذه النافذة والعودة للتطبيق ثم تسجيل الدخول بعد المصادقة.</p></body></html>');
    }
    setSessionCookie(res, createSessionToken(user), req.secure || false);
    applyProfileToConfig(user);
    return res.redirect('/');
  } catch (err) {
    console.error('[auth] google callback failed:', err);
    res.status(500).send(String(err?.message || err));
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res, req.secure);
  res.json({ ok: true });
});

app.get('/api/auth/me', async (req, res) => {
  const session = getSession(req);
  if (!session) return res.status(401).json({ error: 'غير مسجل الدخول.' });
  const user = await resolveSessionUser(req);
  const u = user || { id: 'local-admin', name: 'المسؤول', email: '', phone: '', status: 'approved', isAdmin: true, mode: 'local' };
  res.json({ ok: true, user: safeUserPayload(u) });
});

/* ------------------------------ Admin users ------------------------------ */

app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  try {
    if (supa.enabled) {
      const rows = await listUsers(config);
      return res.json({ users: rows.map(publicUser), mode: 'supabase' });
    }
    const users = localUsers().map(publicLocalUser);
    return res.json({ users, mode: 'local' });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'تعذر جلب المستخدمين.' });
  }
});

app.post('/api/admin/users/:id/approve', requireAuth, requireAdmin, async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  try {
    if (supa.enabled) {
      const row = await setUserStatus(config, req.params.id, 'approved');
      return res.json({ ok: true, user: publicUser(row) });
    }
    const users = localUsers();
    const u = users.find((x) => x.id === req.params.id);
    if (!u) return res.status(404).json({ error: 'المستخدم غير موجود.' });
    u.status = 'approved';
    u.approvedAt = nowIso();
    saveLocalUsers(users);
    return res.json({ ok: true, user: publicLocalUser(u) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'تعذر المصادقة على المستخدم.' });
  }
});

app.post('/api/admin/users/:id/reject', requireAuth, requireAdmin, async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  try {
    if (supa.enabled) {
      const row = await setUserStatus(config, req.params.id, 'rejected');
      return res.json({ ok: true, user: publicUser(row) });
    }
    const users = localUsers();
    const u = users.find((x) => x.id === req.params.id);
    if (!u) return res.status(404).json({ error: 'المستخدم غير موجود.' });
    u.status = 'rejected';
    u.approvedAt = null;
    saveLocalUsers(users);
    return res.json({ ok: true, user: publicLocalUser(u) });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'تعذر تحديث حالة المستخدم.' });
  }
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const config = loadConfig();
  const supa = getSupabaseConfig(config);
  try {
    if (supa.enabled) {
      await deleteUser(config, req.params.id);
      return res.json({ ok: true });
    }
    const users = localUsers().filter((x) => x.id !== req.params.id);
    saveLocalUsers(users);
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: err?.message || 'تعذر حذف المستخدم.' });
  }
});

/* -------------------------------- Bootstrap ------------------------------ */

app.get('/api/bootstrap', requireAuth, (req, res) => {
  const db = loadDb();
  const config = loadConfig();
  res.json({
    emails: sortedEmails(),
    templates: db.templates.slice(),
    archive: sortedArchive(),
    settings: publicSettings(config),
    providerCatalog: providerCatalog(),
    sync: buildSyncStatus(),
    notifications: recentNotifications(),
    currentUser: safeUserPayload(req.user),
    meta: {
      categoryLabels: CATEGORY_LABELS,
      priorityLabels: PRIORITY_LABELS,
      serverTime: nowIso(),
      demoMode: !config.mailboxes.some((mb) => mailboxHasCredentials(mb)),
    },
  });
});

app.get('/api/emails', requireAuth, (req, res) => {
  res.json({ emails: sortedEmails(), sync: buildSyncStatus() });
});

app.patch('/api/emails/:id', requireAuth, async (req, res) => {
  const db = loadDb();
  const email = db.emails.find((e) => e.id === req.params.id);
  if (!email) return res.status(404).json({ error: 'الرسالة غير موجودة.' });
  const body = req.body || {};
  const notifyRelevant = ['priority', 'deadline', 'category', 'isReplied', 'clientName', 'claimNumber'].some((key) => body[key] !== undefined);

  if (body.category !== undefined) {
    if (!CATEGORY_IDS.includes(body.category)) return res.status(400).json({ error: 'تصنيف الطلب غير صالح.' });
    email.category = body.category;
  }
  if (body.priority !== undefined) {
    if (!PRIORITY_IDS.includes(body.priority)) return res.status(400).json({ error: 'درجة الأولوية غير صالحة.' });
    email.priority = body.priority;
  }
  if (body.clientName !== undefined) {
    email.clientName = String(body.clientName).trim().slice(0, 160) || 'غير محدد';
  }
  if (body.claimNumber !== undefined) {
    email.claimNumber = String(body.claimNumber).trim().slice(0, 80);
  }
  if (body.deadline !== undefined) {
    if (body.deadline === null || body.deadline === '') {
      email.deadline = null;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(String(body.deadline))) {
      email.deadline = String(body.deadline);
    } else {
      return res.status(400).json({ error: 'صيغة المهلة غير صالحة.' });
    }
  }
  if (body.markOpened === true) {
    email.isRead = true;
    email.openedAt = nowIso();
  } else {
    if (body.isRead !== undefined) {
      email.isRead = Boolean(body.isRead);
      if (email.isRead && !email.openedAt) email.openedAt = nowIso();
    }
    if (body.isReplied !== undefined) email.isReplied = Boolean(body.isReplied);
  }
  if (body.priorityReason !== undefined) email.priorityReason = String(body.priorityReason).slice(0, 400);
  email.updatedAt = nowIso();
  saveDb();

  let whatsapp = null;
  let freshEmail = publicEmail(email);
  if (notifyRelevant) {
    try {
      const outcome = await notifyEmailById(email.id, { trigger: 'update' });
      if (outcome) {
        whatsapp = outcome.result;
        freshEmail = outcome.email;
      }
    } catch (err) {
      console.warn('[whatsapp] تعذر فحص الإشعار بعد تعديل الرسالة:', err?.message);
    }
  }
  res.json({ email: freshEmail, whatsapp });
});

app.post('/api/emails/bulk-delete', requireAuth, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
  if (!ids.length) return res.status(400).json({ error: 'لم يتم تحديد أي رسالة.' });
  const db = loadDb();
  const idSet = new Set(ids);
  const removed = [];
  db.emails = (db.emails || []).filter((e) => {
    if (!idSet.has(e.id)) return true;
    suppressMailRecord(db, e);
    removed.push(e.id);
    return false;
  });
  if (removed.length) {
    db.notifications = (db.notifications || []).filter((n) => !idSet.has(n.emailId));
    saveDb();
  }
  res.json({ ok: true, removed, count: removed.length });
});

app.delete('/api/emails/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const idx = db.emails.findIndex((e) => e.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'الرسالة غير موجودة.' });
  const [email] = db.emails.splice(idx, 1);
  suppressMailRecord(db, email);
  // Also remove from notifications/archive references are not required; keep archive.
  db.notifications = (db.notifications || []).filter((n) => n.emailId !== email.id);
  saveDb();
  res.json({ ok: true, id: email.id });
});

app.post('/api/emails/:id/analyze', requireAuth, async (req, res) => {
  const db = loadDb();
  const email = db.emails.find((e) => e.id === req.params.id);
  if (!email) return res.status(404).json({ error: 'الرسالة غير موجودة.' });

  const config = loadConfig();
  const providerId = config.ai.activeProvider || 'local';
  await ensureEmailAttachmentsAnalyzed(email);
  const attachmentText = buildAttachmentText(email.attachments);
  const analysisInput = { ...email, attachmentText };
  let analysis;
  let warning = null;
  let source = 'local';

  if (providerId !== 'local') {
    try {
      analysis = await analyzeWithAI(analysisInput, config, providerId);
      source = 'ai';
    } catch (err) {
      warning = `تعذر التحليل بواسطة ${PROVIDER_DEFAULTS[providerId]?.name || providerId}: ${err.message} — تم استعمال التحليل المحلي.`;
      analysis = analyzeLocally(analysisInput);
    }
  } else {
    analysis = analyzeLocally(analysisInput);
  }

  Object.assign(email, analysis);
  email.updatedAt = nowIso();
  saveDb();
  let outcome = null;
  try {
    outcome = await notifyEmailById(email.id, { trigger: 'analyze' });
  } catch (err) {
    console.warn('[whatsapp] تعذر فحص الإشعار بعد التحليل:', err?.message);
  }
  res.json({ email: outcome?.email || publicEmail(email), warning, source, whatsapp: outcome?.result || null });
});

app.post('/api/emails/:id/draft', requireAuth, async (req, res) => {
  const db = loadDb();
  const email = db.emails.find((e) => e.id === req.params.id);
  if (!email) return res.status(404).json({ error: 'الرسالة غير موجودة.' });

  const config = loadConfig();
  const body = req.body || {};
  const defaultTone = config.preferences?.defaultTone || 'formal';
  const tone = TONE_IDS.includes(body.tone) ? body.tone : defaultTone;
  const language = body.language === 'ar' ? 'ar' : 'fr';
  const instructions = typeof body.instructions === 'string' ? body.instructions.slice(0, 1600) : '';
  const template = body.templateId ? db.templates.find((t) => t.id === body.templateId) : null;

  const providerId = config.ai.activeProvider || 'local';
  let warning = null;

  if (providerId === 'local') {
    const local = buildLocalDraft(email, config, { tone, templateBody: template?.body || '', language });
    return res.json({ ...local, language, warning: 'المحرك النشط هو التحليل المحلي؛ فعّل مزود ذكاء اصطناعي للحصول على صياغة أكثر تخصيصًا.' });
  }

  try {
    const draft = await draftWithAI(email, config, {
      tone,
      instructions,
      templateBody: template?.body || '',
      templateName: template?.name || '',
      providerId,
      language,
    });
    return res.json({ ...draft, language, warning: null });
  } catch (err) {
    warning = `تعذرت الصياغة بواسطة ${PROVIDER_DEFAULTS[providerId]?.name || providerId}: ${err.message} — تم استعمال الصياغة المحلية.`;
    const local = buildLocalDraft(email, config, { tone, templateBody: template?.body || '', language });
    return res.json({ ...local, language, warning });
  }
});

app.post('/api/emails/:id/send', requireAuth, async (req, res) => {
  const db = loadDb();
  const email = db.emails.find((e) => e.id === req.params.id);
  if (!email) return res.status(404).json({ error: 'الرسالة غير موجودة.' });

  const body = req.body || {};
  if (body.confirmed !== true) {
    return res.status(400).json({ error: 'يجب تأكيد الإرسال يدويًا أولًا (المراجعة النهائية).' });
  }
  const to = String(body.to || '').trim();
  const subject = String(body.subject || '').trim().slice(0, 300);
  const text = String(body.body || '').replace(/\r\n/g, '\n').trim();
  if (!isValidEmail(to)) return res.status(400).json({ error: 'عنوان المستلم غير صالح.' });
  if (!subject) return res.status(400).json({ error: 'موضوع الرسالة مطلوب.' });
  if (text.length < 10) return res.status(400).json({ error: 'نص الرد قصير جدًا.' });

  // Optional reply attachments (base64). Total capped to protect memory.
  const rawAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 10) : [];
  let totalBytes = 0;
  const attachments = [];
  for (const a of rawAttachments) {
    const name = String(a?.name || a?.filename || 'document').slice(0, 180);
    const contentType = String(a?.contentType || 'application/octet-stream').slice(0, 120);
    const b64 = String(a?.contentBase64 || a?.content || '').replace(/^data:[^;]+;base64,/, '');
    if (!b64) continue;
    const buf = Buffer.from(b64, 'base64');
    if (!buf.length) continue;
    totalBytes += buf.length;
    if (buf.length > MAX_ATTACHMENT_BYTES) {
      return res.status(400).json({ error: `المرفق "${name}" يتجاوز الحد الأقصى (25MB).` });
    }
    if (totalBytes > 20 * 1024 * 1024) {
      return res.status(400).json({ error: 'الحجم الإجمالي للمرفقات كبير جدًا (الحد 20MB).' });
    }
    attachments.push({ filename: name, content: buf, contentType, size: buf.length });
  }

  const config = loadConfig();
  const isDemoEmail = email.source === 'demo' || email.mailboxId === 'demo' || String(email.from?.email || '').endsWith('.example');
  let delivery = 'demo';
  let senderEmail = 'demo@mizan.local';
  let senderMailboxId = 'demo';
  let sendResult = null;

  if (!isDemoEmail) {
    const requestedMailboxId = body.mailboxId || email.mailboxId;
    const mb = config.mailboxes.find((m) => m.id === requestedMailboxId);
    if (!mb) {
      return res.status(400).json({ error: 'علبة البريد المرسل منها غير مربوطة. اختر علبة متاحة أو أضف العلبة من الإعدادات.' });
    }
    if (!mailboxHasCredentials(mb)) {
      return res.status(400).json({ error: mailboxMissingCredentialsMessage(mb) });
    }
    try {
      const auth = await mailboxMailAuth(mb, config);
      sendResult = await sendViaGmail({
        ...auth,
        displayName: mb.displayName,
        to,
        subject,
        body: text,
        inReplyTo: email.messageId || undefined,
        references: email.references || undefined,
        attachments,
      });
      delivery = 'smtp';
      senderEmail = mb.email;
      senderMailboxId = mb.id;
    } catch (err) {
      return res.status(502).json({ error: err.message || 'تعذر إرسال الرسالة عبر Gmail.' });
    }
  }

  const now = nowIso();
  const archiveItem = {
    id: newId('arc'),
    emailId: email.id,
    to,
    toName: `${email.from?.name || ''}${email.company ? ` – ${email.company}` : ''}`.replace(/^ – /, ''),
    subject,
    body: text,
    category: email.category,
    priority: email.priority,
    company: email.company,
    kind: 'reply',
    sent: delivery === 'smtp',
    delivery,
    simulated: delivery === 'demo',
    fromEmail: senderEmail,
    mailboxId: senderMailboxId,
    messageId: sendResult?.messageId || null,
    attachments: attachments.map((a) => ({ name: a.filename, contentType: a.contentType, size: a.size })),
    createdAt: now,
  };
  db.archive.push(archiveItem);
  email.isReplied = true;
  email.isRead = true;
  email.openedAt = email.openedAt || now;
  email.updatedAt = now;
  saveDb();

  return res.json({
    ok: true,
    delivery,
    simulated: delivery === 'demo',
    message: delivery === 'smtp' ? 'تم إرسال الرد عبر Gmail وحفظ نسخة في الأرشيف.' : 'وضع تجريبي: لم يُرسل بريد فعلي، وتم حفظ الرد في الأرشيف.',
    email: publicEmail(email),
    archiveItem,
    sendResult,
  });
});

/* ------------------------------- Attachments ----------------------------- */

function findEmailAndAttachment(emailId, attachmentId) {
  const db = loadDb();
  const email = db.emails.find((e) => e.id === emailId);
  if (!email) return { db, email: null, att: null };
  const att = (email.attachments || []).find((a) => a.id === attachmentId);
  return { db, email, att };
}

app.get('/api/emails/:emailId/attachments/:attachmentId/content', requireAuth, (req, res) => {
  const { att } = findEmailAndAttachment(req.params.emailId, req.params.attachmentId);
  if (!att) return res.status(404).json({ error: 'المرفق غير موجود.' });
  if (!att.storedName) {
    return res.status(404).json({ error: 'محتوى هذا المرفق غير متوفر (قد يكون كبير الحجم أو لم يُخزَّن عند الاستلام).' });
  }
  const buffer = readAttachmentBuffer(att.storedName);
  if (!buffer) return res.status(404).json({ error: 'ملف المرفق غير موجود على القرص.' });

  const download = req.query.download === '1';
  const originalMime = String(att.contentType || 'application/octet-stream').split(';')[0].trim().toLowerCase();
  let mime = originalMime || 'application/octet-stream';
  const riskyInline = /html|xml|javascript|ecmascript/.test(mime) && mime !== 'image/svg+xml';
  if (!download && riskyInline) mime = 'text/plain; charset=utf-8';
  if (mime.startsWith('text/') && !/charset/i.test(mime)) mime += '; charset=utf-8';

  const ext = String(att.storedName).split('.').pop() || 'bin';
  const asciiName = `attachment.${ext.replace(/[^a-z0-9]/gi, '') || 'bin'}`;
  const encodedName = encodeURIComponent(att.filename || asciiName);

  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', String(buffer.length));
  res.setHeader('Content-Disposition', `${download ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodedName}`);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; sandbox");
  res.end(buffer);
});

app.post('/api/emails/:emailId/attachments/:attachmentId/summary', requireAuth, async (req, res) => {
  const { db, email, att } = findEmailAndAttachment(req.params.emailId, req.params.attachmentId);
  if (!email || !att) return res.status(404).json({ error: 'المرفق غير موجود.' });
  const body = req.body || {};
  let text = typeof body.text === 'string' ? body.text.slice(0, 20000) : '';
  const force = Boolean(body.force);

  if (att.summary && !force) {
    return res.json({ attachment: publicAttachment(att), cached: true, warning: null });
  }

  // The browser cannot OCR scanned PDFs/images: fall back to the text that the
  // server already extracted (PDF text layer or Windows OCR) for this attachment.
  if (text.replace(/\s+/g, ' ').trim().length < 20) {
    await ensureEmailAttachmentsAnalyzed({ attachments: [att] });
    const stored = String(att.extractedText || '').slice(0, 20000);
    if (stored.trim().length >= 20) text = stored;
  }

  const config = loadConfig();
  const providerId = config.ai.activeProvider || 'local';
  const usableText = text.replace(/\s+/g, ' ').trim();
  let result = null;
  let warning = null;

  if (providerId !== 'local' && usableText.length >= 20) {
    try {
      const ai = await summarizeAttachmentWithAI({
        filename: att.filename,
        contentType: att.contentType,
        size: att.size,
        text,
        email,
        config,
        providerId,
      });
      result = { summary: ai.summary, summarySource: 'ai', summaryProvider: providerId };
    } catch (err) {
      warning = `تعذر تلخيص المرفق بواسطة ${PROVIDER_DEFAULTS[providerId]?.name || providerId}: ${err.message} — تم استعمال التلخيص المحلي.`;
    }
  }
  if (!result) {
    result = {
      summary: summarizeAttachmentLocally({ filename: att.filename, contentType: att.contentType, text, email }),
      summarySource: 'local',
      summaryProvider: null,
    };
  }
  att.summary = result.summary;
  att.summarySource = result.summarySource;
  att.summaryProvider = result.summaryProvider;
  att.summarizedAt = nowIso();
  if (usableText.length >= 15) {
    const extracted = String(text).slice(0, MAX_EXTRACT_CHARS);
    att.extractedText = extracted;
    att.extractedChars = extracted.length;
    att.extractionMethod = att.extractionMethod || 'extracted';
    att.extractionWarning = null;
    if (!att.analyzedAt) att.analyzedAt = nowIso();
  }
  saveDb();
  return res.json({ attachment: publicAttachment(att), cached: false, warning });
});

/* --------------------------------- Templates ----------------------------- */

function validateTemplatePayload(body, { partial = false } = {}) {
  const out = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name ?? '').trim();
    if (!name) throw new Error('اسم النموذج مطلوب.');
    if (name.length > 120) throw new Error('اسم النموذج طويل جدًا.');
    out.name = name;
  }
  if (!partial || body.category !== undefined) {
    if (!CATEGORY_IDS.includes(body.category)) throw new Error('تصنيف النموذج غير صالح.');
    out.category = body.category;
  }
  if (!partial || body.subject !== undefined) {
    const subject = String(body.subject ?? '').trim();
    if (subject.length > 300) throw new Error('موضوع النموذج طويل جدًا.');
    out.subject = subject;
  }
  if (!partial || body.body !== undefined) {
    const text = String(body.body ?? '').replace(/\r\n/g, '\n').trim();
    if (!text) throw new Error('نص النموذج مطلوب.');
    if (text.length > 20000) throw new Error('نص النموذج طويل جدًا.');
    out.body = text;
  }
  return out;
}

app.get('/api/templates', requireAuth, (req, res) => {
  res.json({ templates: loadDb().templates.slice() });
});

app.post('/api/templates', requireAuth, (req, res) => {
  let payload;
  try {
    payload = validateTemplatePayload(req.body || {});
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  const db = loadDb();
  const now = nowIso();
  const template = { id: newId('tpl'), ...payload, createdAt: now, updatedAt: now };
  db.templates.push(template);
  saveDb();
  res.status(201).json({ template });
});

app.put('/api/templates/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const template = db.templates.find((t) => t.id === req.params.id);
  if (!template) return res.status(404).json({ error: 'النموذج غير موجود.' });
  let payload;
  try {
    payload = validateTemplatePayload(req.body || {}, { partial: true });
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  Object.assign(template, payload, { updatedAt: nowIso() });
  saveDb();
  res.json({ template });
});

app.delete('/api/templates/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const idx = db.templates.findIndex((t) => t.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'النموذج غير موجود.' });
  const [removed] = db.templates.splice(idx, 1);
  saveDb();
  res.json({ ok: true, removed });
});

/* ---------------------------------- Archive ------------------------------ */

app.get('/api/archive', requireAuth, (req, res) => {
  res.json({ archive: sortedArchive() });
});

app.post('/api/archive', requireAuth, (req, res) => {
  const body = req.body || {};
  const to = String(body.to || '').trim().slice(0, 180);
  const subject = String(body.subject || '').trim().slice(0, 300);
  const text = String(body.body || '').replace(/\r\n/g, '\n').trim().slice(0, 40000);
  if (!subject) return res.status(400).json({ error: 'موضوع الرد مطلوب قبل الحفظ في الأرشيف.' });
  if (text.length < 10) return res.status(400).json({ error: 'نص الرد قصير جدًا.' });
  const category = CATEGORY_IDS.includes(body.category) ? body.category : 'info';
  const key = body.emailId ? loadDb().emails.find((e) => e.id === body.emailId) : null;
  const item = {
    id: newId('arc'),
    emailId: key?.id || null,
    to,
    toName: String(body.toName || (key ? `${key.from?.name || ''}${key.company ? ` – ${key.company}` : ''}` : '')).slice(0, 200),
    subject,
    body: text,
    category,
    priority: key?.priority || null,
    company: String(body.company || key?.company || '').slice(0, 160),
    kind: body.kind === 'reply' ? 'reply' : 'draft',
    sent: false,
    delivery: 'archive',
    fromEmail: String(body.fromEmail || '').slice(0, 180),
    mailboxId: body.mailboxId || null,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  loadDb().archive.push(item);
  saveDb();
  res.status(201).json({ item });
});

app.delete('/api/archive/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const idx = db.archive.findIndex((a) => a.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'العنصر غير موجود في الأرشيف.' });
  const [removed] = db.archive.splice(idx, 1);
  saveDb();
  res.json({ ok: true, removed });
});



/* --------------------------------- Senders -------------------------------- */

function normalizeSenderEmail(v){ return String(v||'').trim().toLowerCase(); }

function cleanSenderText(v, max){
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

function senderFieldsFromBody(body){
  const src = body && typeof body === 'object' ? body : {};
  const out = {};
  if(src.name !== undefined) out.name = cleanSenderText(src.name, 120);
  if(src.phone !== undefined) out.phone = cleanSenderText(src.phone, 40);
  if(src.company !== undefined) out.company = cleanSenderText(src.company, 160);
  if(src.department !== undefined) out.department = cleanSenderText(src.department, 120);
  if(src.notes !== undefined) out.notes = cleanSenderText(src.notes, 300);
  return out;
}

function senderSuggestions(db){
  const registered = new Set((db.senders||[]).map(s=>normalizeSenderEmail(s.email)).filter(Boolean));
  const seen = new Map();
  for(const e of (db.emails||[])){
    const email = normalizeSenderEmail(e?.from?.email);
    if(!email || registered.has(email) || seen.has(email)) continue;
    seen.set(email, {
      email,
      name: String(e?.from?.name || '').trim(),
      company: String(e?.company || '').trim(),
      lastSeen: e?.date || e?.createdAt || null,
      sampleSubject: String(e?.subject || '').trim(),
      count: 1,
    });
  }
  for(const e of (db.emails||[])){
    const email = normalizeSenderEmail(e?.from?.email);
    const it = seen.get(email);
    if(it) it.count = (it.count||0) + 1;
  }
  // fix double count: we initialized 1 and added again
  for(const it of seen.values()){ it.count = Math.max(1, (it.count||1) - 1); }
  return [...seen.values()].sort((a,b)=> new Date(b.lastSeen||0)-new Date(a.lastSeen||0));
}

app.get('/api/senders', requireAuth, (req, res) => {
  const db = loadDb();
  const senders = (db.senders||[]).slice().sort((a,b)=> new Date(b.createdAt||0)-new Date(a.createdAt||0));
  res.json({ senders, suggestions: senderSuggestions(db) });
});

app.post('/api/senders', requireAuth, (req, res) => {
  const db = loadDb();
  const email = normalizeSenderEmail(req.body?.email);
  if(!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'بريد المرسل غير صالح.' });
  if(!Array.isArray(db.senders)) db.senders = [];
  const fields = senderFieldsFromBody(req.body);
  const existing = db.senders.find(s => normalizeSenderEmail(s.email) === email);
  if(existing){
    Object.assign(existing, fields);
    existing.phone = existing.phone || '';
    existing.department = existing.department || '';
    existing.updatedAt = nowIso();
    saveDb();
    return res.json({ sender: existing, created:false });
  }
  const sender = {
    id: newId('snd'),
    email,
    name: fields.name || '',
    phone: fields.phone || '',
    company: fields.company || '',
    department: fields.department || '',
    notes: fields.notes || '',
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };
  db.senders.push(sender);
  saveDb();
  res.json({ sender, created:true });
});

// Edit all sender details (email, name, phone, insurance company, department).
app.patch('/api/senders/:id', requireAuth, (req, res) => {
  const db = loadDb();
  if(!Array.isArray(db.senders)) db.senders = [];
  const sender = db.senders.find(s => s.id === req.params.id);
  if(!sender) return res.status(404).json({ error: 'المرسل غير موجود.' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  let nextEmail = sender.email;
  if(body.email !== undefined){
    nextEmail = normalizeSenderEmail(body.email);
    if(!nextEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) return res.status(400).json({ error: 'بريد المرسل غير صالح.' });
    const clash = db.senders.find(s => s.id !== sender.id && normalizeSenderEmail(s.email) === nextEmail);
    if(clash) return res.status(409).json({ error: 'يوجد مرسل مسجل بهذا البريد الإلكتروني بالفعل.' });
  }
  const fields = senderFieldsFromBody(body);
  Object.assign(sender, fields);
  sender.email = nextEmail;
  sender.phone = sender.phone || '';
  sender.department = sender.department || '';
  sender.updatedAt = nowIso();
  saveDb();
  res.json({ sender });
});

app.delete('/api/senders/:id', requireAuth, (req, res) => {
  const db = loadDb();
  const before = (db.senders||[]).length;
  db.senders = (db.senders||[]).filter(s => s.id !== req.params.id);
  if(db.senders.length === before) return res.status(404).json({ error: 'المرسل غير موجود.' });
  saveDb();
  res.json({ ok:true });
});
/* --------------------------------- Settings ------------------------------ */

app.get('/api/settings', requireAuth, (req, res) => {
  res.json({ settings: publicSettings(loadConfig()), providerCatalog: providerCatalog() });
});

app.put('/api/settings/supabase', requireAuth, requireAdmin, (req, res) => {
  const config = loadConfig();
  const body = req.body || {};
  const next = { ...(config.supabase || { url: '', anonKey: '', adminEmail: '' }) };
  if (body.url !== undefined) next.url = String(body.url || '').trim().replace(/\/+$/, '');
  if (body.anonKey !== undefined) {
    const v = String(body.anonKey || '').trim();
    if (v && v !== '__KEEP__') next.anonKey = v;
    if (v === '') next.anonKey = '';
  }
  if (body.adminEmail !== undefined) next.adminEmail = normalizeEmail(body.adminEmail);
  config.supabase = next;
  saveConfig();
  res.json({ ok: true, settings: publicSettings(config) });
});

app.put('/api/settings/preferences', requireAuth, (req, res) => {
  const config = loadConfig();
  const body = req.body || {};
  if (body.signature !== undefined) {
    const signature = String(body.signature).replace(/\r\n/g, '\n').trim();
    if (signature.length > 1500) return res.status(400).json({ error: 'نص التوقيع طويل جدًا.' });
    config.preferences.signature = signature;
  }
  if (body.defaultTone !== undefined) {
    if (!TONE_IDS.includes(body.defaultTone)) return res.status(400).json({ error: 'نبرة الصياغة غير صالحة.' });
    config.preferences.defaultTone = body.defaultTone;
  }
  if (body.autoAnalyze !== undefined) config.preferences.autoAnalyze = Boolean(body.autoAnalyze);
  saveConfig();
  res.json({ settings: publicSettings(config) });
});

/* ------------------------------- AI settings ----------------------------- */

app.put('/api/settings/ai/active', requireAuth, (req, res) => {
  const config = loadConfig();
  const providerId = String(req.body?.providerId || '');
  const def = PROVIDER_DEFAULTS[providerId];
  if (!def) return res.status(400).json({ error: 'مزود الذكاء الاصطناعي غير معروف.' });
  if (providerId !== 'local' && def.needsKey && !config.ai.providers?.[providerId]?.apiKey) {
    return res.status(400).json({ error: `أضف مفتاح API الخاص بـ ${def.name} واحفظه أولًا، ثم فعّله كمحرك نشط.` });
  }
  config.ai.activeProvider = providerId;
  saveConfig();
  res.json({ settings: publicSettings(config) });
});

app.put('/api/settings/ai/:providerId', requireAuth, (req, res) => {
  const providerId = req.params.providerId;
  const def = PROVIDER_DEFAULTS[providerId];
  if (!def || def.kind === 'local') return res.status(400).json({ error: 'مزود الذكاء الاصطناعي غير معروف.' });
  const config = loadConfig();
  const body = req.body || {};
  const current = config.ai.providers?.[providerId] || { apiKey: '', model: def.defaultModel, baseUrl: '' };
  let apiKey = current.apiKey || '';
  if (body.clearKey === true) apiKey = '';
  else if (typeof body.apiKey === 'string' && body.apiKey.trim()) apiKey = body.apiKey.trim();
  const model = typeof body.model === 'string' && body.model.trim() ? body.model.trim().slice(0, 160) : current.model || def.defaultModel;
  let baseUrl = current.baseUrl || '';
  if (typeof body.baseUrl === 'string') {
    try {
      baseUrl = validateAiBaseUrl(body.baseUrl.trim());
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
  }
  if (def.needsKey && !apiKey) {
    return res.status(400).json({ error: `أدخل مفتاح API الخاص بـ ${def.name} أولًا.` });
  }
  config.ai.providers[providerId] = { apiKey, model, baseUrl };
  let note = null;
  if (config.ai.activeProvider === providerId && def.needsKey && !apiKey) {
    config.ai.activeProvider = 'local';
    note = `تم حذف المفتاح، لذا أُعيد المحرك النشط إلى «التحليل المحلي».`;
  }
  saveConfig();
  res.json({ settings: publicSettings(config), note });
});

app.post('/api/settings/ai/:providerId/test', requireAuth, async (req, res) => {
  const providerId = req.params.providerId;
  const def = PROVIDER_DEFAULTS[providerId];
  if (!def) return res.status(400).json({ error: 'مزود الذكاء الاصطناعي غير معروف.' });
  const config = loadConfig();
  const body = req.body || {};
  try {
    const overrides = {};
    if (typeof body.apiKey === 'string' && body.apiKey.trim()) overrides.apiKey = body.apiKey.trim();
    if (typeof body.model === 'string' && body.model.trim()) overrides.model = body.model.trim();
    if (typeof body.baseUrl === 'string' && body.baseUrl.trim()) overrides.baseUrl = body.baseUrl.trim();
    const result = await testProvider(config, providerId, overrides);
    return res.json(result);
  } catch (err) {
    return res.status(400).json({ error: err?.message || 'فشل اختبار الاتصال.' });
  }
});

/* ------------------------------ WhatsApp alerts -------------------------- */

app.get('/api/whatsapp/notifications', requireAuth, (req, res) => {
  res.json({ notifications: recentNotifications(60), settings: publicSettings(loadConfig()) });
});

app.put('/api/settings/whatsapp', requireAuth, async (req, res) => {
  const config = loadConfig();
  const body = req.body || {};
  let next;
  try {
    next = applyWhatsAppSettings(config.whatsapp, body);
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }
  config.whatsapp = next;
  saveConfig();

  let sweep = null;
  if (next.enabled && body.runSweep !== false) {
    // Newly enabled / changed window: catch any mail already inside the window.
    sweep = await sweepWhatsApp('settings', { max: 3 });
  }
  return res.json({
    ok: true,
    settings: publicSettings(config),
    whatsapp: publicWhatsAppSettings(config.whatsapp),
    sweep,
    notifications: recentNotifications(40),
  });
});

app.post('/api/whatsapp/test', requireAuth, async (req, res) => {
  const config = loadConfig();
  const db = loadDb();
  try {
    const result = await sendWhatsAppTest({
      config,
      db,
      phoneOverride: typeof req.body?.phone === 'string' ? req.body.phone : '',
      trigger: 'test',
    });
    saveDb();
    return res.json({ ...result, notifications: recentNotifications(40), settings: publicSettings(config) });
  } catch (err) {
    saveDb();
    return res.status(400).json({
      error: err?.message || 'تعذر إرسال رسالة اختبار واتساب.',
      notifications: recentNotifications(40),
      settings: publicSettings(config),
    });
  }
});

app.get('/api/whatsapp/linked/status', requireAuth, (req, res) => {
  res.json({ ok: true, linked: publicLinkedStatus(), settings: publicSettings(loadConfig()) });
});

app.post('/api/whatsapp/linked/start', requireAuth, async (req, res) => {
  try {
    const linked = await startWhatsAppLinked();
    return res.json({ ok: true, linked, settings: publicSettings(loadConfig()) });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'تعذر بدء ربط واتساب.',
      linked: publicLinkedStatus(),
    });
  }
});

app.post('/api/whatsapp/linked/logout', requireAuth, async (req, res) => {
  try {
    const linked = await logoutWhatsAppLinked();
    return res.json({ ok: true, linked, settings: publicSettings(loadConfig()) });
  } catch (err) {
    return res.status(500).json({
      error: err?.message || 'تعذر فصل واتساب المرتبط.',
      linked: publicLinkedStatus(),
    });
  }
});

app.post('/api/emails/:id/notify', requireAuth, async (req, res) => {
  const db = loadDb();
  const email = db.emails.find((e) => e.id === req.params.id);
  if (!email) return res.status(404).json({ error: 'الرسالة غير موجودة.' });
  const force = req.body?.force !== false;
  const outcome = await notifyEmailById(email.id, { trigger: 'manual', force });
  const config = loadConfig();
  if (!outcome) return res.status(404).json({ error: 'الرسالة غير موجودة.' });
  const result = outcome.result;
  let message = '';
  if (result.status === 'sent') message = `تم إرسال إشعار واتساب إلى ${result.to || config.whatsapp?.phone || ''}.`;
  else if (result.status === 'simulated') message = 'سُجّل الإشعار في وضع المحاكاة (لم تُضبط قناة إرسال بعد). اضبط قناة واتساب من الإعدادات لإرسال حقيقي.';
  else if (result.status === 'failed') message = result.error || 'تعذر إرسال الإشعار.';
  else if (result.skipped && result.duplicate) message = 'سبق إرسال إشعار لهذه الرسالة بنفس المهلة.';
  else message = result.reason || 'الرسالة غير مؤهلة لإشعار واتساب.';
  return res.json({
    ok: Boolean(result.ok),
    ...result,
    message,
    email: outcome.email,
    settings: publicSettings(config),
    notifications: recentNotifications(40),
  });
});

/* --------------------------- Google OAuth 2.0 ----------------------------- */

const pendingGoogleOAuth = new Map();
const OAUTH_PENDING_TTL_MS = 30 * 60 * 1000;

function cleanupPendingGoogleOAuth() {
  const now = Date.now();
  for (const [state, pending] of pendingGoogleOAuth.entries()) {
    if (now - pending.createdAt > OAUTH_PENDING_TTL_MS) pendingGoogleOAuth.delete(state);
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function oauthResultPage({ ok, message }) {
  const title = ok ? 'تم الربط بنجاح' : 'تعذر إتمام الربط';
  const accent = ok ? '#1f7a4d' : '#b23b1f';
  const bg = ok ? '#eaf7ef' : '#fdeee8';
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Boite Mail — ${escapeHtml(title)}</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; background: #0f1a2b; font-family: "Segoe UI", Tahoma, Arial, sans-serif; padding: 24px; }
  .card { width: min(560px, 100%); background: #fffdf8; border-radius: 20px; padding: 30px 28px; box-shadow: 0 24px 60px rgba(0,0,0,.35); text-align: center; }
  .badge { width: 62px; height: 62px; border-radius: 50%; background: ${bg}; color: ${accent}; display: flex; align-items: center; justify-content: center; margin: 0 auto 16px; font-size: 32px; font-weight: 700; }
  h1 { margin: 0 0 10px; font-size: 22px; color: #0f1a2b; }
  p { margin: 0; color: #4a5568; line-height: 1.9; font-size: 15px; word-break: break-word; }
  .hint { margin-top: 18px; font-size: 13px; color: #6b7280; }
  button { margin-top: 20px; border: 0; border-radius: 11px; padding: 10px 22px; background: #0f1a2b; color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  button:hover { opacity: .9; }
</style>
</head>
<body>
  <main class="card">
    <div class="badge">${ok ? '✓' : '!'}</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    <p class="hint">يمكنك إغلاق هذه الصفحة والعودة إلى تطبيق Boite Mail.</p>
    <button type="button" onclick="window.close()">إغلاق الصفحة</button>
  </main>
  <script>setTimeout(function(){ try { window.close(); } catch (e) {} }, ${ok ? 2500 : 12000});</script>
</body>
</html>`;
}

function sendOAuthResultPage(res, status, ok, message) {
  res.status(status).type('html').send(oauthResultPage({ ok, message }));
}

app.put('/api/settings/google-oauth', requireAuth, (req, res) => {
  const config = loadConfig();
  const body = req.body || {};
  if (!config.googleOAuth || typeof config.googleOAuth !== 'object') {
    config.googleOAuth = { clientId: '', clientSecret: '' };
  }
  const prevClientId = String(config.googleOAuth.clientId || '').trim();
  if (body.clientId !== undefined) {
    const nextClientId = String(body.clientId || '').trim();
    if (nextClientId && !/\.apps\.googleusercontent\.com$/i.test(nextClientId)) {
      return res.status(400).json({ error: 'Google OAuth Client ID يجب أن ينتهي بـ .apps.googleusercontent.com.' });
    }
    if (nextClientId !== prevClientId) {
      config.googleOAuth.clientId = nextClientId;
      config.googleOAuth.clientSecret = '';
    }
  }
  if (typeof body.clientSecret === 'string' && body.clientSecret.trim()) {
    config.googleOAuth.clientSecret = body.clientSecret.trim();
  }
  if (body.clearClientSecret === true) {
    config.googleOAuth.clientSecret = '';
  }
  saveConfig();
  res.json({ ok: true, settings: publicSettings(config) });
});

app.post('/api/oauth/google/start', requireAuth, (req, res) => {
  cleanupPendingGoogleOAuth();
  const config = loadConfig();
  const body = req.body || {};
  const clientId = String(config.googleOAuth?.clientId || '').trim();
  if (!clientId) {
    return res.status(400).json({ error: 'أضف Google OAuth Client ID من إعدادات Gmail أولًا.' });
  }
  const purpose = body.purpose === 'reconnect' ? 'reconnect' : 'add';
  let mb = null;
  let email = '';
  if (purpose === 'reconnect') {
    mb = config.mailboxes.find((m) => m.id === String(body.mailboxId || ''));
    if (!mb) return res.status(404).json({ error: 'علبة البريد غير موجودة.' });
    if (syncState.runningIds.has(mb.id)) {
      return res.status(409).json({ error: 'انتظر انتهاء المزامنة الجارية قبل إعادة الربط عبر Google.' });
    }
    email = mb.email.toLowerCase();
  } else {
    email = String(body.email || '').trim().toLowerCase();
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'عنوان Gmail غير صالح. أدخل عنوانًا مثل nom@gmail.com.' });
    }
    if (config.mailboxes.some((m) => m.email.toLowerCase() === email)) {
      return res.status(409).json({ error: 'هذه العلبة مضافة بالفعل. استخدم زر «إعادة الربط عبر Google» من قائمة العلبة.' });
    }
    if (config.mailboxes.length >= 12) {
      return res.status(400).json({ error: 'الحد الأقصى هو 12 علبة بريد.' });
    }
  }

  const state = randomOAuthState();
  const { verifier, challenge } = createPkcePair();
  const redirectUri = googleRedirectUri();
  const pending = {
    state,
    purpose,
    mailboxId: mb?.id || null,
    email,
    displayName:
      purpose === 'add'
        ? String(body.displayName || '').trim().slice(0, 80) || email.split('@')[0]
        : '',
    fetchLimit: purpose === 'add' ? clampInt(body.fetchLimit, 5, 50, 20) : 0,
    autoSyncMin: purpose === 'add' ? clampInt(body.autoSyncMin, 0, 60, 2) : 0,
    codeVerifier: verifier,
    redirectUri,
    createdAt: Date.now(),
    status: 'pending',
    error: null,
  };
  pendingGoogleOAuth.set(state, pending);
  const url = buildGoogleAuthUrl({
    clientId,
    redirectUri,
    state,
    codeChallenge: challenge,
    loginHint: email,
  });
  return res.json({ ok: true, state, url, redirectUri });
});

app.get('/api/oauth/google/callback', async (req, res) => {
  cleanupPendingGoogleOAuth();
  const state = String(req.query.state || '');
  const pending = pendingGoogleOAuth.get(state);
  if (!pending) {
    return sendOAuthResultPage(res, 400, false, 'طلب الربط غير صالح أو انتهت صلاحيته. أعد المحاولة من داخل التطبيق.');
  }
  if (pending.status !== 'pending') {
    const alreadyOk = pending.status === 'success';
    return sendOAuthResultPage(
      res,
      alreadyOk ? 200 : 400,
      alreadyOk,
      alreadyOk ? 'تم ربط الحساب مسبقًا. يمكنك العودة إلى تطبيق Boite Mail.' : pending.error || 'تعذر إتمام الربط.',
    );
  }

  const oauthError = String(req.query.error || '');
  if (oauthError) {
    pending.status = 'error';
    pending.error = oauthError === 'access_denied' ? 'تم إلغاء تسجيل الدخول من Google.' : `رفض Google طلب الربط: ${oauthError}`;
    return sendOAuthResultPage(res, 400, false, pending.error);
  }
  const code = String(req.query.code || '');
  if (!code) {
    pending.status = 'error';
    pending.error = 'لم يعد Google رمز التفويض. أعد المحاولة.';
    return sendOAuthResultPage(res, 400, false, pending.error);
  }

  try {
    const config = loadConfig();
    const clientId = String(config.googleOAuth?.clientId || '').trim();
    if (!clientId) {
      throw new Error('Google OAuth Client ID غير مضبوط. أضفه من إعدادات Gmail.');
    }
    const tokens = await exchangeGoogleCode({
      code,
      clientId,
      clientSecret: String(config.googleOAuth?.clientSecret || ''),
      redirectUri: pending.redirectUri,
      codeVerifier: pending.codeVerifier,
    });
    let email = emailFromIdToken(tokens.id_token);
    if (!email) email = await fetchGoogleUserEmail(tokens.access_token);
    email = String(email || '').trim().toLowerCase();
    if (!email || !isValidEmail(email)) {
      throw new Error('تعذر معرفة عنوان Gmail المرتبط. أعد المحاولة.');
    }
    if (email !== pending.email.toLowerCase()) {
      throw new Error(`الحساب المختار (${email}) لا يطابق البريد المطلوب (${pending.email}). أعد المحاولة واختر الحساب الصحيح.`);
    }
    const oauthData = {
      refreshToken: tokens.refresh_token || '',
      accessToken: tokens.access_token || '',
      expiresAt: Date.now() + Math.max(60, Number(tokens.expires_in) || 3600) * 1000,
      scope: tokens.scope || '',
      tokenType: tokens.token_type || 'Bearer',
      connectedAt: nowIso(),
      refreshedAt: null,
    };
    let mb;
    if (pending.purpose === 'add') {
      if (!oauthData.refreshToken) {
        throw new Error('لم يعد Google رمز تحديث دائم (refresh token). أعد المحاولة وتأكد من الموافقة على الوصول دون اتصال.');
      }
      if (config.mailboxes.some((m) => m.email.toLowerCase() === email)) {
        throw new Error('هذه العلبة مضافة بالفعل. استخدم زر «إعادة الربط عبر Google» من قائمة العلبة.');
      }
      if (config.mailboxes.length >= 12) {
        throw new Error('الحد الأقصى هو 12 علبة بريد.');
      }
      mb = mailboxDefaults({
        email,
        authType: 'oauth',
        appPassword: '',
        oauth: oauthData,
        displayName: pending.displayName || email.split('@')[0],
        fetchLimit: pending.fetchLimit || 20,
        autoSyncMin: pending.autoSyncMin ?? 2,
      });
      config.mailboxes.push(mb);
    } else {
      mb = config.mailboxes.find((m) => m.id === pending.mailboxId);
      if (!mb) throw new Error('علبة البريد لم تعد موجودة.');
      if (!oauthData.refreshToken) oauthData.refreshToken = mb.oauth?.refreshToken || '';
      if (!oauthData.refreshToken) {
        throw new Error('لم يعد Google رمز تحديث دائم (refresh token). أعد المحاولة وتأكد من الموافقة على الوصول دون اتصال.');
      }
      mb.authType = 'oauth';
      mb.appPassword = '';
      mb.oauth = oauthData;
      mb.lastSyncError = null;
      mb.verifiedAt = null;
    }
    saveConfig();
    pending.status = 'success';
    pending.mailboxId = mb.id;
    pending.email = email;
    return sendOAuthResultPage(
      res,
      200,
      true,
      `تم ربط ${email} بتطبيق Boite Mail بنجاح. يمكنك إغلاق هذه الصفحة والعودة إلى التطبيق.`,
    );
  } catch (err) {
    pending.status = 'error';
    pending.error = err?.message || 'تعذر إتمام ربط Google.';
    console.warn('[oauth] فشل ربط Google:', pending.error);
    return sendOAuthResultPage(res, 400, false, pending.error);
  }
});

app.get('/api/oauth/google/status', requireAuth, (req, res) => {
  cleanupPendingGoogleOAuth();
  const pending = pendingGoogleOAuth.get(String(req.query.state || ''));
  if (!pending) {
    return res.json({ ok: true, status: 'expired', error: 'انتهت صلاحية طلب الربط عبر Google. ابدأ من جديد.' });
  }
  if (pending.status === 'pending') {
    return res.json({ ok: true, status: 'pending' });
  }
  if (pending.status === 'error') {
    return res.json({ ok: true, status: 'error', error: pending.error || 'تعذر ربط Google.' });
  }
  const config = loadConfig();
  const mb = config.mailboxes.find((m) => m.id === pending.mailboxId);
  return res.json({
    ok: true,
    status: 'success',
    email: pending.email,
    mailbox: mb ? publicMailbox(mb) : null,
    settings: publicSettings(config),
  });
});

app.post('/api/oauth/google/cancel', requireAuth, (req, res) => {
  const state = String(req.body?.state || '');
  if (state) pendingGoogleOAuth.delete(state);
  res.json({ ok: true });
});

/* ----------------------------- Mailbox settings -------------------------- */

app.post('/api/mailboxes', requireAuth, (req, res) => {
  const config = loadConfig();
  const body = req.body || {};
  const email = String(body.email || '').trim().toLowerCase();
  if (!isValidEmail(email)) return res.status(400).json({ error: 'عنوان Gmail غير صالح. أدخل عنوانًا مثل nom@gmail.com.' });
  if (config.mailboxes.some((m) => m.email.toLowerCase() === email)) {
    return res.status(409).json({ error: 'هذه العلبة مضافة بالفعل. يمكنك تعديل إعداداتها من القائمة.' });
  }
  const appPassword = String(body.appPassword || '').replace(/\s+/g, '');
  if (!appPassword) return res.status(400).json({ error: 'أدخل كلمة مرور التطبيق الخاصة بحساب Gmail (16 حرفًا).' });
  if (config.mailboxes.length >= 12) return res.status(400).json({ error: 'الحد الأقصى هو 12 علبة بريد.' });
  const mb = mailboxDefaults({
    email,
    appPassword,
    displayName: String(body.displayName || '').trim().slice(0, 80) || email.split('@')[0],
    fetchLimit: clampInt(body.fetchLimit, 5, 50, 20),
    autoSyncMin: clampInt(body.autoSyncMin, 0, 60, 2),
  });
  config.mailboxes.push(mb);
  saveConfig();
  res.status(201).json({ mailbox: publicMailbox(mb), settings: publicSettings(config) });
});

app.put('/api/mailboxes/:id', requireAuth, (req, res) => {
  const config = loadConfig();
  const mb = config.mailboxes.find((m) => m.id === req.params.id);
  if (!mb) return res.status(404).json({ error: 'علبة البريد غير موجودة.' });
  const body = req.body || {};
  let credentialsChanged = false;
  const newPassword = typeof body.appPassword === 'string' ? body.appPassword.replace(/\s+/g, '') : '';

  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (!isValidEmail(email)) return res.status(400).json({ error: 'عنوان Gmail غير صالح.' });
    if (config.mailboxes.some((m) => m.id !== mb.id && m.email.toLowerCase() === email)) {
      return res.status(409).json({ error: 'هذه العلبة مضافة بالفعل.' });
    }
    if (email !== mb.email.toLowerCase()) {
      if (mb.authType === 'oauth' && !newPassword) {
        return res.status(400).json({ error: 'لا يمكن تغيير بريد علبة مرتبطة عبر Google OAuth. استخدم بريد الحساب نفسه أو احذف العلبة وأضفها من جديد.' });
      }
      mb.email = email;
      credentialsChanged = true;
    }
  }
  if (newPassword) {
    // Saving a new app password switches the mailbox back to the legacy method.
    mb.authType = 'appPassword';
    mb.oauth = null;
    mb.appPassword = newPassword;
    credentialsChanged = true;
  }
  if (body.displayName !== undefined) {
    mb.displayName = String(body.displayName).trim().slice(0, 80) || mb.email.split('@')[0];
  }
  if (body.fetchLimit !== undefined) mb.fetchLimit = clampInt(body.fetchLimit, 5, 50, mb.fetchLimit || 20);
  if (body.autoSyncMin !== undefined) mb.autoSyncMin = clampInt(body.autoSyncMin, 0, 60, mb.autoSyncMin ?? 2);
  if (credentialsChanged) {
    mb.lastUid = 0;
    mb.verifiedAt = null;
    mb.lastSyncError = null;
    mb.lastSyncAt = null;
  }
  saveConfig();
  res.json({ mailbox: publicMailbox(mb), settings: publicSettings(config) });
});

app.delete('/api/mailboxes/:id', requireAuth, (req, res) => {
  const config = loadConfig();
  const idx = config.mailboxes.findIndex((m) => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: 'علبة البريد غير موجودة.' });
  if (syncState.runningIds.has(req.params.id)) {
    return res.status(409).json({ error: 'لا يمكن حذف العلبة أثناء جريان المزامنة. انتظر انتهاءها.' });
  }
  const [removed] = config.mailboxes.splice(idx, 1);
  saveConfig();
  if (removed?.authType === 'oauth' && removed.oauth?.refreshToken) {
    void revokeGoogleToken(removed.oauth.refreshToken);
  }
  res.json({ ok: true, settings: publicSettings(config) });
});

app.post('/api/mailboxes/:id/test', requireAuth, async (req, res) => {
  const config = loadConfig();
  const mb = config.mailboxes.find((m) => m.id === req.params.id);
  if (!mb) return res.status(404).json({ error: 'علبة البريد غير موجودة.' });
  try {
    const auth = await mailboxMailAuth(mb, config);
    await testGmailConnection({ ...auth });
    mb.verifiedAt = nowIso();
    mb.lastSyncError = null;
    saveConfig();
    return res.json({
      ok: true,
      message: 'تم الاتصال بنجاح بخادمي Gmail (IMAP للقراءة وSMTP للإرسال).',
      mailbox: publicMailbox(mb),
      settings: publicSettings(loadConfig()),
    });
  } catch (err) {
    mb.lastSyncError = err.message;
    saveConfig();
    return res.status(400).json({ error: err.message, mailbox: publicMailbox(mb) });
  }
});

app.post('/api/mailboxes/:id/sync', requireAuth, async (req, res) => {
  const config = loadConfig();
  const mb = config.mailboxes.find((m) => m.id === req.params.id);
  if (!mb) return res.status(404).json({ error: 'علبة البريد غير موجودة.' });
  const result = await runMailboxSync(mb.id, { reason: 'manual' });
  res.json({
    ok: Boolean(result.ok),
    result,
    emails: sortedEmails(),
    settings: publicSettings(loadConfig()),
    sync: buildSyncStatus(),
  });
});

app.post('/api/sync', requireAuth, async (req, res) => {
  const config = loadConfig();
  if (!config.mailboxes.length) {
    return res.status(400).json({ error: 'لم تتم إضافة أي علبة بريد بعد. أضف علبة Gmail من الإعدادات أولًا.' });
  }
  const summary = await runAllMailboxesSync({ reason: 'manual' });
  res.json({
    ...summary,
    emails: sortedEmails(),
    settings: publicSettings(loadConfig()),
    sync: buildSyncStatus(),
  });
});

app.get('/api/sync/status', requireAuth, (req, res) => {
  res.json({ sync: buildSyncStatus() });
});

/* ------------------------------ API 404 / errors ------------------------- */

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'المسار المطلوب غير موجود.' });
});

/* ------------------------------ Static frontend -------------------------- */

if (fs.existsSync(DIST_DIR)) {
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; script-src 'self'; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'self'",
    );
    next();
  });
  app.use(express.static(DIST_DIR, { index: false, maxAge: '1h' }));
  app.get('*', (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
} else {
  app.use(express.static(PUBLIC_DIR));
  app.get('*', (req, res) => {
    res
      .status(503)
      .type('text/plain; charset=utf-8')
      .send('واجهة التطبيق لم تُبنَ بعد. شغّل "npm run build" ثم أعد تشغيل الخادم، أو استعمل "npm run dev" للتطوير.');
  });
}

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'حجم البيانات المرسلة كبير جدًا.' });
  }
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'صيغة JSON غير صالحة.' });
  }
  console.error('[server] خطأ غير متوقع:', err);
  return res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم. راجع سجل الخادم لمزيد من التفاصيل.' });
});

/* --------------------------------- Start --------------------------------- */

const server = app.listen(PORT, HOST, () => {
  const config = loadConfig();
  console.log(`\n  لوحة قيادة البريد الإلكتروني | Gestion de Boîte Mail`);
  console.log(`  ➜  http://localhost:${PORT}`);
  console.log(`  ➜  علب البريد المضافة: ${config.mailboxes.length} | المحرك النشط: ${PROVIDER_DEFAULTS[config.ai.activeProvider]?.name || config.ai.activeProvider}`);
  const wa = publicWhatsAppSettings(config.whatsapp);
  console.log(`  ➜  إشعارات واتساب: ${wa.enabled ? `مفعّلة — القناة: ${wa.activeChannelLabel}${wa.simulated ? ' (محاكاة)' : ''} — الرقم: ${wa.phone}` : 'غير مفعّلة'}`);
  console.log(`  ➜  كلمة مرور الدخول مضبوطة (APP_PASSWORD أو server/data/password.txt).\n`);
  // Restore an already-linked WhatsApp Web session (free automatic channel).
  initWhatsAppLinked();
  // Analyse attachments of previously stored messages (PDF text / OCR) in the background.
  setTimeout(() => { void backfillAttachmentAnalysis(); }, 3500);
  // Kick off the auto-sync scheduler shortly after startup.
  setTimeout(() => { schedulerTick(); }, 6000);
});

const scheduler = setInterval(() => { schedulerTick(); }, 15_000);
if (typeof scheduler.unref === 'function') scheduler.unref();

function shutdown() {
  clearInterval(scheduler);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
