import { execFile } from 'node:child_process';
import { loadConfig, saveConfig, newId, nowIso } from './store.js';
import { formatArabicDate } from './analysis.js';
import { sendLinkedWhatsApp, publicLinkedStatus } from './whatsappLinked.js';

/**
 * Automatic WhatsApp alerts for urgent incoming mail whose stated deadline
 * falls today or within the next two days.
 *
 * Channels (all optional, configured from the Settings page):
 *  - callmebot : free personal WhatsApp API (GET api.callmebot.com)
 *  - ultramsg  : UltraMsg gateway (POST api.ultramsg.com)
 *  - meta      : official WhatsApp Cloud API (POST graph.facebook.com)
 *  - webhook   : generic JSON webhook (n8n / Make / Evolution / WAHA ...)
 *  - simulation: when "auto" is selected and no channel credentials exist,
 *                alerts are still recorded in-app so nothing is lost.
 */

export const WHATSAPP_DEFAULTS = {
  enabled: false,
  phone: '',
  provider: 'auto',
  windowDays: 2,
  callmebotApiKey: '',
  ultramsgInstanceId: '',
  ultramsgToken: '',
  metaToken: '',
  metaPhoneNumberId: '',
  webhookUrl: '',
  webhookToken: '',
};

const PROVIDER_IDS = ['auto', 'desktop', 'linked', 'callmebot', 'ultramsg', 'meta', 'webhook', 'simulation'];
const HOUR = 3600 * 1000;
const RETRY_AFTER_MS = 3 * 60 * 1000;
const MAX_NOTIFICATIONS = 300;
const MAX_SWEEP_PER_RUN = 5;

/* --------------------------------- helpers -------------------------------- */

export function normalizeWhatsAppPhone(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  return `+${digits}`;
}

export function isValidWhatsAppPhone(value) {
  const raw = String(value || '').trim();
  const digits = raw.replace(/[^\d]/g, '');
  // International format: country code included, 8–15 digits, must not start with 0.
  return /^\+?[\d\s\-()]+$/.test(raw) && digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0');
}

function startOfLocalDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function deadlineDayDiff(deadlineIso, now = new Date()) {
  if (!deadlineIso) return null;
  const d = new Date(deadlineIso);
  if (Number.isNaN(d.getTime())) return null;
  return Math.round((startOfLocalDay(d) - startOfLocalDay(now)) / (24 * HOUR));
}

export function deadlineDateKey(deadlineIso) {
  if (!deadlineIso) return '';
  const d = new Date(deadlineIso);
  if (Number.isNaN(d.getTime())) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function notificationKey(email) {
  return `${email.id}:${deadlineDateKey(email.deadline)}`;
}

export function deadlineRelativeLabel(dayDiff) {
  if (dayDiff === null || dayDiff === undefined) return 'غير محددة';
  if (dayDiff === 0) return 'اليوم';
  if (dayDiff === 1) return 'غدًا';
  if (dayDiff === 2) return 'بعد غدٍ';
  if (dayDiff < 0) return `فاتت المهلة (${Math.abs(dayDiff)} يوم)`;
  return `بعد ${dayDiff} أيام`;
}

function clampWindowDays(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 2;
  return Math.min(2, Math.max(0, Math.round(n)));
}

function configuredChannels(wa) {
  const list = [];
  if (wa.metaToken && wa.metaPhoneNumberId) list.push('meta');
  if (wa.ultramsgInstanceId && wa.ultramsgToken) list.push('ultramsg');
  if (wa.callmebotApiKey) list.push('callmebot');
  if (wa.webhookUrl) list.push('webhook');
  return list;
}

export function resolveWhatsAppChannel(wa) {
  const waCfg = { ...WHATSAPP_DEFAULTS, ...(wa || {}) };
  const provider = PROVIDER_IDS.includes(waCfg.provider) ? waCfg.provider : 'auto';
  if (provider !== 'auto') {
    if (provider === 'desktop') {
      return { channel: 'desktop', simulated: false, ready: true, note: 'يفتح تطبيق واتساب المثبت على الجهاز مع الرسالة جاهزة.' };
    }
    if (provider === 'linked') {
      return { channel: 'linked', simulated: false, ready: true, note: 'يرسل من حساب واتساب المرتبط بمسح QR — مجاني وتلقائي بالكامل.' };
    }
    if (provider === 'simulation') return { channel: 'simulation', simulated: true, ready: true };
    if (provider === 'meta') {
      return waCfg.metaToken && waCfg.metaPhoneNumberId
        ? { channel: 'meta', simulated: false, ready: true }
        : { channel: 'meta', simulated: false, ready: false, missing: 'أدخل رمز WhatsApp Cloud API ومعرّف رقم الهاتف (Phone Number ID).' };
    }
    if (provider === 'ultramsg') {
      return waCfg.ultramsgInstanceId && waCfg.ultramsgToken
        ? { channel: 'ultramsg', simulated: false, ready: true }
        : { channel: 'ultramsg', simulated: false, ready: false, missing: 'أدخل معرّف النسخة (Instance ID) ورمز UltraMsg.' };
    }
    if (provider === 'callmebot') {
      return waCfg.callmebotApiKey
        ? { channel: 'callmebot', simulated: false, ready: true }
        : { channel: 'callmebot', simulated: false, ready: false, missing: 'أدخل مفتاح API الخاص بـ CallMeBot.' };
    }
    if (provider === 'webhook') {
      return waCfg.webhookUrl
        ? { channel: 'webhook', simulated: false, ready: true }
        : { channel: 'webhook', simulated: false, ready: false, missing: 'أدخل عنوان الـ Webhook.' };
    }
  }
  const available = configuredChannels(waCfg);
  if (available.length) return { channel: available[0], simulated: false, ready: true };
  if (publicLinkedStatus({ includeQr: false }).connected) {
    return { channel: 'linked', simulated: false, ready: true };
  }
  return { channel: 'simulation', simulated: true, ready: true };
}

export function buildUrgentMessage(email, wa, now = new Date()) {
  const dayDiff = deadlineDayDiff(email.deadline, now);
  const rel = deadlineRelativeLabel(dayDiff);
  const dateTxt = dayDiff !== null ? formatArabicDate(email.deadline) : '';
  const lines = ['🔔 *لوحة قيادة البريد الإلكتروني | بريد عاجل يستوجب إجراءً*', ''];
  if (email.company) lines.push(`🏢 الشركة: ${email.company}`);
  if (email.from?.name) lines.push(`👤 المُرسِل: ${email.from.name}`);
  if (email.clientName) lines.push(`🧾 الموكل: ${email.clientName}`);
  if (email.claimNumber) lines.push(`📁 رقم الملف: ${email.claimNumber}`);
  lines.push(`📨 الموضوع: ${clip(email.subject || '', 160)}`);
  if (dayDiff !== null) {
    const when = dayDiff === 0 ? 'اليوم' : dayDiff === 1 ? 'غدًا' : dayDiff === 2 ? 'بعد غدٍ' : rel;
    lines.push(`⏳ المهلة: ${when}${dateTxt ? ` (${dateTxt})` : ''}`);
  }
  const action = clip(String(email.action || email.priorityReason || email.summary || '').replace(/\s+/g, ' ').trim(), 260);
  if (action) lines.push(`✅ الإجراء المطلوب: ${action}`);
  lines.push('', '— أُرسل تلقائيًا من لوحة قيادة البريد الإلكتروني لإدارة البريد القانوني.');
  return lines.join('\n');
}

function clip(text, max) {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readBodySafe(res) {
  try {
    return await res.text();
  } catch {
    return '';
  }
}

/* ------------------------------ channel senders --------------------------- */

// Opens a custom-protocol URL (whatsapp://...) with the OS default handler.
// The URL is passed through an environment variable so neither cmd.exe nor
// PowerShell can mangle percent-encoded Arabic text or `&` separators.
function openExternalUrl(url, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const isWin = process.platform === 'win32';
    const file = isWin ? 'powershell.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
    const args = isWin
      ? ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:MIZAN_EXTERNAL_URL']
      : [url];
    const options = {
      windowsHide: true,
      timeout: timeoutMs,
      env: isWin ? { ...process.env, MIZAN_EXTERNAL_URL: url } : process.env,
    };
    execFile(file, args, options, (err, _stdout, stderr) => {
      if (!err) return resolve();
      const detail = String(stderr || err.message || '').trim();
      return reject(new Error(detail ? `تعذر فتح تطبيق واتساب: ${clip(detail, 180)}` : 'تعذر فتح تطبيق واتساب.'));
    });
  });
}

async function dispatchWhatsApp({ channel, wa, phone, text }) {
  const digits = String(phone || '').replace(/[^\d]/g, '');

  if (channel === 'desktop') {
    const waUrl = `whatsapp://send?phone=${digits}&text=${encodeURIComponent(text)}`;
    await openExternalUrl(waUrl);
    return { detail: 'WhatsApp Desktop — الرسالة جاهزة في التطبيق، اضغط زر الإرسال لتأكيد الإشعار.' };
  }

  if (channel === 'linked') {
    const res = await sendLinkedWhatsApp({ phone: `+${digits}`, text });
    return { detail: res.detail };
  }

  if (channel === 'callmebot') {
    const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(`+${digits}`)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(wa.callmebotApiKey)}`;
    let res;
    try {
      res = await fetchWithTimeout(url, { method: 'GET' });
    } catch (err) {
      throw new Error(err?.name === 'AbortError' ? 'انتهت مهلة الاتصال بخدمة CallMeBot.' : 'تعذر الاتصال بخدمة CallMeBot. تحقق من اتصال الإنترنت.');
    }
    const body = await readBodySafe(res);
    if (!res.ok) throw new Error(`رفضت خدمة CallMeBot الطلب (${res.status}). تحقق من مفتاح API والرقم.`);
    if (/apikey|api key|not allowed|invalid|error|missing/i.test(body) && !/message queued|sent|success/i.test(body)) {
      throw new Error(`ردّت CallMeBot بخطأ: ${clip(body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(), 160) || 'استجابة غير متوقعة'}`);
    }
    return { detail: 'CallMeBot' };
  }

  if (channel === 'ultramsg') {
    const instance = encodeURIComponent(String(wa.ultramsgInstanceId || '').replace(/[^\w-]/g, ''));
    const url = `https://api.ultramsg.com/${instance}/messages/chat`;
    let res;
    try {
      res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: wa.ultramsgToken, to: digits, body: text }).toString(),
      });
    } catch (err) {
      throw new Error(err?.name === 'AbortError' ? 'انتهت مهلة الاتصال بخدمة UltraMsg.' : 'تعذر الاتصال بخدمة UltraMsg.');
    }
    const raw = await readBodySafe(res);
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      // keep raw
    }
    if (!res.ok || (data && data.error)) {
      const msg = data?.error ? (typeof data.error === 'string' ? data.error : JSON.stringify(data.error)) : clip(raw, 160);
      throw new Error(`رفضت UltraMsg الرسالة: ${msg || `رمز ${res.status}`}`);
    }
    return { detail: 'UltraMsg' };
  }

  if (channel === 'meta') {
    const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(wa.metaPhoneNumberId)}/messages`;
    let res;
    try {
      res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${wa.metaToken}` },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: digits,
          type: 'text',
          text: { preview_url: false, body: text },
        }),
      });
    } catch (err) {
      throw new Error(err?.name === 'AbortError' ? 'انتهت مهلة الاتصال بـ WhatsApp Cloud API.' : 'تعذر الاتصال بـ WhatsApp Cloud API.');
    }
    const raw = await readBodySafe(res);
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      // ignore
    }
    if (!res.ok || data?.error) {
      const e = data?.error;
      let msg = e?.message || clip(raw, 160);
      if (e?.code === 131047 || /re-engagement|24.?hour/i.test(String(msg))) {
        msg = 'لا يمكن إرسال رسالة نصية حرة خارج نافذة 24 ساعة في WhatsApp Cloud API؛ استعمل قالبًا معتمدًا أو اختر مزودًا آخر.';
      }
      throw new Error(`رفضت WhatsApp Cloud API الرسالة: ${msg || `رمز ${res.status}`}`);
    }
    return { detail: data?.messages?.[0]?.id || 'WhatsApp Cloud API' };
  }

  if (channel === 'webhook') {
    let target;
    try {
      target = new URL(wa.webhookUrl);
    } catch {
      throw new Error('عنوان الـ Webhook غير صالح.');
    }
    const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
    if (!['http:', 'https:'].includes(target.protocol) || (target.protocol === 'http:' && !localHosts.has(target.hostname))) {
      throw new Error('لأسباب أمنية يجب أن يكون عنوان الـ Webhook عبر HTTPS (أو http لمضيف محلي).');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (wa.webhookToken) headers.Authorization = `Bearer ${wa.webhookToken}`;
    let res;
    try {
      res = await fetchWithTimeout(target.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify({ event: 'urgent_mail', to: `+${digits}`, phone: `+${digits}`, message: text, text }),
      });
    } catch (err) {
      throw new Error(err?.name === 'AbortError' ? 'انتهت مهلة الاتصال بخدمة الـ Webhook.' : 'تعذر الاتصال بخدمة الـ Webhook.');
    }
    const raw = await readBodySafe(res);
    if (!res.ok) throw new Error(`رفض الـ Webhook الطلب (${res.status}): ${clip(raw, 120)}`);
    return { detail: 'Webhook' };
  }

  // simulation
  return { detail: 'محاكاة داخلية' };
}

/* --------------------------------- logging -------------------------------- */

function pushNotification(db, record) {
  if (!Array.isArray(db.notifications)) db.notifications = [];
  db.notifications.push(record);
  if (db.notifications.length > MAX_NOTIFICATIONS) {
    db.notifications.splice(0, db.notifications.length - MAX_NOTIFICATIONS);
  }
}

/* ------------------------------- eligibility ------------------------------ */

export function evaluateWhatsAppEligibility(email, wa, now = new Date()) {
  const waCfg = { ...WHATSAPP_DEFAULTS, ...(wa || {}) };
  if (!waCfg.enabled) return { eligible: false, code: 'disabled', reason: 'إشعارات واتساب غير مفعّلة.' };

  const dayDiff = deadlineDayDiff(email.deadline, now);
  const windowDays = clampWindowDays(waCfg.windowDays);

  if (!isValidWhatsAppPhone(waCfg.phone)) {
    return { eligible: false, code: 'no_phone', reason: 'لم يُسجَّل رقم واتساب صالح في الإعدادات.', dayDiff };
  }
  if (email.isReplied) return { eligible: false, code: 'replied', reason: 'تم الرد على هذه الرسالة.', dayDiff };
  if (email.priority !== 'urgent') {
    return { eligible: false, code: 'not_urgent', reason: 'الأولوية ليست «عاجل».', dayDiff };
  }
  // User rule: top-priority (urgent) should trigger WhatsApp notification.
  // Keep only a hard guard for past deadlines.
  if (dayDiff !== null && dayDiff < 0) {
    return { eligible: false, code: 'past', reason: 'انقضت المهلة المحددة لهذه الرسالة.', dayDiff };
  }
  return {
    eligible: true,
    code: 'eligible',
    reason: `بريد عاجل يستوجب إجراءً — المهلة: ${deadlineRelativeLabel(dayDiff)} (${formatArabicDate(email.deadline)}).`,
    dayDiff,
  };
}

/* ------------------------------ main notifier ----------------------------- */

export async function maybeNotifyEmail(email, { trigger = 'sweep', force = false, db, config, now = new Date() } = {}) {
  const cfg = config || loadConfig();
  const database = db;
  const wa = { ...WHATSAPP_DEFAULTS, ...(cfg.whatsapp || {}) };
  const evaluation = evaluateWhatsAppEligibility(email, wa, now);

  if (!evaluation.eligible) {
    return { status: evaluation.code, ok: false, skipped: true, reason: evaluation.reason, eligible: false };
  }

  const key = notificationKey(email);
  const existing = email.whatsapp;
  const sameKey = existing && existing.key === key;

  if (sameKey && !force) {
    if (existing.status === 'sent') {
      return { status: 'already_notified', ok: true, skipped: true, duplicate: true, eligible: true, channel: existing.channel, at: existing.at, notificationId: existing.notificationId };
    }
    if (existing.status === 'simulated' && resolveWhatsAppChannel(wa).simulated) {
      // Still only simulating: do not duplicate the in-app log entry.
      return { status: 'already_notified', ok: true, skipped: true, duplicate: true, eligible: true, channel: existing.channel, at: existing.at, notificationId: existing.notificationId };
    }
    if (existing.status === 'failed') {
      const age = Date.now() - new Date(existing.at).getTime();
      if (Number.isFinite(age) && age >= 0 && age < RETRY_AFTER_MS) {
        return { status: 'retry_wait', ok: false, skipped: true, eligible: true, error: existing.error, reason: existing.error };
      }
    }
  }

  const target = resolveWhatsAppChannel(wa);
  const phone = wa.phone;
  const text = buildUrgentMessage(email, wa, now);
  const notificationId = newId('ntf');
  const at = nowIso();

  let status = 'failed';
  let error = null;
  let detail = null;

  if (!target.ready) {
    error = target.missing || 'قناة الإرسال غير مكتملة الإعداد.';
  } else {
    try {
      const res = await dispatchWhatsApp({ channel: target.channel, wa, phone, text });
      status = target.simulated ? 'simulated' : 'sent';
      detail = res.detail;
      error = null;
    } catch (err) {
      error = err?.message || 'تعذر إرسال إشعار واتساب.';
    }
  }

  const record = {
    id: notificationId,
    emailId: email.id,
    emailSubject: email.subject || '',
    company: email.company || '',
    clientName: email.clientName || '',
    claimNumber: email.claimNumber || '',
    deadline: email.deadline || null,
    dayDiff: evaluation.dayDiff,
    key,
    status,
    channel: target.channel,
    to: phone,
    message: text,
    error,
    detail,
    trigger,
    createdAt: at,
  };
  pushNotification(database, record);

  email.whatsapp = {
    key,
    status,
    channel: target.channel,
    to: phone,
    at,
    error,
    notificationId,
    dayDiff: evaluation.dayDiff,
  };

  return {
    status,
    ok: status === 'sent' || status === 'simulated',
    eligible: true,
    channel: target.channel,
    simulated: status === 'simulated',
    error,
    notificationId,
    key,
    to: phone,
    dayDiff: evaluation.dayDiff,
  };
}

export async function runWhatsAppSweep(db, { trigger = 'sweep', config, now = new Date(), max = MAX_SWEEP_PER_RUN } = {}) {
  const cfg = config || loadConfig();
  const wa = { ...WHATSAPP_DEFAULTS, ...(cfg.whatsapp || {}) };
  if (!wa.enabled || !isValidWhatsAppPhone(wa.phone)) {
    return { ok: true, skipped: true, processed: [], sent: 0, simulated: 0, failed: 0 };
  }

  const target = resolveWhatsAppChannel(wa);
  const eligible = [];
  for (const email of db.emails || []) {
    const ev = evaluateWhatsAppEligibility(email, wa, now);
    if (!ev.eligible) continue;
    const key = notificationKey(email);
    const st = email.whatsapp;
    if (st && st.key === key) {
      if (st.status === 'sent') continue;
      // A simulated record must not block the first real delivery once a real channel is configured.
      if (st.status === 'simulated' && target.simulated) continue;
      if (st.status === 'failed') {
        const age = Date.now() - new Date(st.at).getTime();
        if (Number.isFinite(age) && age >= 0 && age < RETRY_AFTER_MS) continue;
      }
    }
    eligible.push(email);
  }
  eligible.sort((a, b) => new Date(a.deadline).getTime() - new Date(b.deadline).getTime());

  const processed = [];
  for (const email of eligible.slice(0, max)) {
    const result = await maybeNotifyEmail(email, { trigger, db, config: cfg, now });
    processed.push({ emailId: email.id, subject: email.subject, ...result });
  }

  const sent = processed.filter((p) => p.status === 'sent').length;
  const simulated = processed.filter((p) => p.status === 'simulated').length;
  const failed = processed.filter((p) => p.status === 'failed').length;
  const remaining = Math.max(0, eligible.length - max);
  return { ok: true, processed, sent, simulated, failed, remaining };
}

export async function sendWhatsAppTest({ config, db, phoneOverride, trigger = 'test' }) {
  const cfg = config || loadConfig();
  const wa = { ...WHATSAPP_DEFAULTS, ...(cfg.whatsapp || {}) };
  const phone = normalizeWhatsAppPhone(phoneOverride || wa.phone);
  if (!isValidWhatsAppPhone(phone)) {
    throw new Error('أدخل رقم واتساب صالحًا بالصيغة الدولية أولًا (مثال: ‎+212612345678).');
  }
  const target = resolveWhatsAppChannel(wa);
  const now = new Date();
  const text = [
    '✅ *لوحة قيادة البريد الإلكتروني | اختبار إشعار واتساب*',
    '',
    'تم ضبط هذه القناة بنجاح. ستصلك هنا تنبيهات البريد الوارد العاجل الذي يستوجب إجراءً خلال اليوم أو اليومين المقبلين.',
    '',
    `🕒 وقت الاختبار: ${formatArabicDate(now.toISOString())} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`,
  ].join('\n');

  const notificationId = newId('ntf');
  const at = nowIso();
  let status = 'failed';
  let error = null;
  let detail = null;

  if (!target.ready) {
    error = target.missing || 'قناة الإرسال غير مكتملة الإعداد.';
  } else {
    try {
      const res = await dispatchWhatsApp({ channel: target.channel, wa, phone, text });
      status = target.simulated ? 'simulated' : 'sent';
      detail = res.detail;
    } catch (err) {
      error = err?.message || 'تعذر إرسال رسالة الاختبار.';
    }
  }

  pushNotification(db, {
    id: notificationId,
    emailId: null,
    emailSubject: 'رسالة اختبار',
    company: '',
    clientName: '',
    claimNumber: '',
    deadline: null,
    dayDiff: null,
    key: null,
    status,
    channel: target.channel,
    to: phone,
    message: text,
    error,
    detail,
    trigger,
    createdAt: at,
  });

  if (status === 'failed') {
    const err = new Error(error || 'تعذر إرسال رسالة اختبار واتساب.');
    err.channel = target.channel;
    throw err;
  }

  return { ok: true, status, simulated: status === 'simulated', channel: target.channel, to: phone, error: null, notificationId, message: status === 'simulated' ? 'وضع المحاكاة: سُجّل التنبيه داخل التطبيق فقط. اضبط إحدى قنوات الإرسال لإرسال حقيقي إلى واتساب.' : 'تم إرسال رسالة الاختبار إلى واتساب.' };
}

/* ------------------------------ public settings --------------------------- */

export function publicWhatsAppSettings(waRaw) {
  const wa = { ...WHATSAPP_DEFAULTS, ...(waRaw || {}) };
  const target = resolveWhatsAppChannel(wa);
  const channels = configuredChannels(wa);
  const days = [0, 1, 2].map((d) => ({
    value: d,
    label: d === 0 ? 'نفس اليوم فقط' : d === 1 ? 'اليوم وغدًا' : 'اليوم واليومان المقبلان',
  }));
  return {
    enabled: Boolean(wa.enabled),
    phone: wa.phone || '',
    provider: PROVIDER_IDS.includes(wa.provider) ? wa.provider : 'auto',
    windowDays: clampWindowDays(wa.windowDays),
    providerIds: PROVIDER_IDS,
    windowOptions: days,
    hasCallmebotKey: Boolean(wa.callmebotApiKey),
    callmebotKeyHint: maskSecret(wa.callmebotApiKey),
    ultramsgInstanceId: wa.ultramsgInstanceId || '',
    hasUltramsgToken: Boolean(wa.ultramsgToken),
    ultramsgTokenHint: maskSecret(wa.ultramsgToken),
    hasMetaToken: Boolean(wa.metaToken),
    metaTokenHint: maskSecret(wa.metaToken),
    metaPhoneNumberId: wa.metaPhoneNumberId || '',
    webhookUrl: wa.webhookUrl || '',
    hasWebhookToken: Boolean(wa.webhookToken),
    webhookTokenHint: maskSecret(wa.webhookToken),
    configuredChannels: channels,
    activeChannel: target.channel,
    activeChannelLabel: channelLabel(target.channel),
    simulated: target.simulated,
    ready: target.ready,
    linked: publicLinkedStatus({ includeQr: false }),
  };
}

export function channelLabel(channel) {
  switch (channel) {
    case 'callmebot':
      return 'CallMeBot (واتساب شخصي)';
    case 'ultramsg':
      return 'UltraMsg';
    case 'meta':
      return 'WhatsApp Cloud API (Meta)';
    case 'webhook':
      return 'Webhook مخصص';
    case 'linked':
      return 'WhatsApp المرتبط (QR — مجاني)';
    case 'desktop':
      return 'تطبيق WhatsApp Desktop';
    case 'simulation':
      return 'محاكاة داخلية (بدون إرسال حقيقي)';
    default:
      return channel || 'غير محدد';
  }
}

function maskSecret(secret) {
  const s = String(secret || '');
  if (!s) return '';
  if (s.length <= 8) return '••••••••';
  return `${s.slice(0, 3)}••••••${s.slice(-4)}`;
}

/** Validate & merge the PUT payload into the stored WhatsApp settings. */
export function applyWhatsAppSettings(current, body = {}) {
  const next = { ...WHATSAPP_DEFAULTS, ...(current || {}) };

  if (body.enabled !== undefined) next.enabled = Boolean(body.enabled);

  if (body.phone !== undefined) {
    const rawPhone = String(body.phone || '').trim();
    if (rawPhone && !isValidWhatsAppPhone(rawPhone)) {
      throw new Error('رقم واتساب غير صالح. أدخله بالصيغة الدولية مع رمز البلد دون صفر في البداية (مثال: ‎+212612345678).');
    }
    next.phone = normalizeWhatsAppPhone(rawPhone);
  }

  if (body.provider !== undefined) {
    if (!PROVIDER_IDS.includes(body.provider)) throw new Error('قناة إشعارات واتساب غير معروفة.');
    next.provider = body.provider;
  }

  if (body.windowDays !== undefined) {
    const n = Number(body.windowDays);
    if (!Number.isFinite(n) || n < 0 || n > 2) throw new Error('نطاق المهلة يجب أن يكون بين اليوم واليومين المقبلين.');
    next.windowDays = Math.round(n);
  }

  const setSecret = (field, value) => {
    if (value === undefined) return;
    if (value === null) {
      next[field] = '';
      return;
    }
    const s = String(value).trim();
    if (s) next[field] = s;
  };
  setSecret('callmebotApiKey', body.callmebotApiKey);
  setSecret('ultramsgToken', body.ultramsgToken);
  setSecret('metaToken', body.metaToken);
  setSecret('webhookToken', body.webhookToken);

  if (body.ultramsgInstanceId !== undefined) {
    const v = String(body.ultramsgInstanceId || '').trim();
    if (v && !/^[\w-]{2,64}$/.test(v)) throw new Error('معرّف نسخة UltraMsg غير صالح.');
    next.ultramsgInstanceId = v;
  }
  if (body.metaPhoneNumberId !== undefined) {
    const v = String(body.metaPhoneNumberId || '').trim();
    if (v && !/^\d{5,25}$/.test(v)) throw new Error('معرّف رقم الهاتف (Phone Number ID) يجب أن يكون أرقامًا فقط.');
    next.metaPhoneNumberId = v;
  }
  if (body.webhookUrl !== undefined) {
    const v = String(body.webhookUrl || '').trim();
    if (v) {
      let url;
      try {
        url = new URL(v);
      } catch {
        throw new Error('عنوان الـ Webhook غير صالح.');
      }
      const localHosts = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
      if (!['http:', 'https:'].includes(url.protocol) || (url.protocol === 'http:' && !localHosts.has(url.hostname))) {
        throw new Error('لأسباب أمنية يجب أن يكون عنوان الـ Webhook عبر HTTPS (أو http لمضيف محلي).');
      }
      next.webhookUrl = url.toString();
    } else {
      next.webhookUrl = '';
    }
  }

  if (next.enabled) {
    if (!isValidWhatsAppPhone(next.phone)) {
      throw new Error('سجّل رقم واتساب صالحًا قبل تفعيل الإشعارات التلقائية.');
    }
    const target = resolveWhatsAppChannel(next);
    if (!target.ready) throw new Error(target.missing || 'قناة إرسال واتساب المختارة غير مكتملة الإعداد.');
  }

  return next;
}

export function whatsappSummary() {
  const wa = { ...WHATSAPP_DEFAULTS, ...(loadConfig().whatsapp || {}) };
  return publicWhatsAppSettings(wa);
}

export { PROVIDER_IDS as WHATSAPP_PROVIDER_IDS };
