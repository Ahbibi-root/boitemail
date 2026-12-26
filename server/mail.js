import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

const DAY = 24 * 3600 * 1000;

function normalizePassword(pass) {
  return String(pass || '').replace(/[\s\u00a0\u200f\u200e]+/g, '');
}

function validateCredentials({ email, appPassword, accessToken, authType }) {
  const cleanEmail = String(email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('عنوان Gmail غير صالح. أدخل عنوانًا مثل nom@gmail.com.');
  }
  const useOAuth = authType === 'oauth' || Boolean(accessToken);
  if (useOAuth) {
    const token = String(accessToken || '').trim();
    if (!token) {
      throw new Error('ربط Google OAuth غير مكتمل. أعد الربط عبر Google من إعدادات العلبة.');
    }
    return { email: cleanEmail, accessToken: token, mode: 'oauth' };
  }
  const cleanPass = normalizePassword(appPassword);
  if (!cleanPass) {
    throw new Error('أدخل كلمة مرور التطبيق الخاصة بحساب Gmail.');
  }
  return { email: cleanEmail, password: cleanPass, mode: 'appPassword' };
}

function friendlyMailError(err, phase = 'mail', mode = 'appPassword') {
  const raw = String(err?.responseText || err?.message || err || '');
  const code = String(err?.code || err?.serverResponseCode || '');
  const lower = raw.toLowerCase();

  if (/auth|invalid login|invalid credentials|username and password not accepted|badcredentials|eauth|invalid_grant|xoauth/i.test(`${code} ${lower}`)) {
    if (mode === 'oauth') {
      return new Error('تعذر التحقق من ربط Google OAuth مع Gmail. أعد الربط عبر Google من إعدادات العلبة ثم أعد المحاولة.');
    }
    return new Error(
      'رفض خادم Gmail بيانات الدخول. تأكد من عنوان Gmail، ومن استعمال كلمة مرور التطبيق المكوّنة من 16 حرفًا (وليس كلمة مرور الحساب العادية)، ومن تفعيل التحقق بخطوتين.',
    );
  }
  if (/enotfound|etimedout|econnection|esocket|econnrefused|network|timeout|greeting/i.test(`${code} ${lower}`)) {
    return new Error('تعذر الاتصال بخادم Gmail. تحقق من اتصال الإنترنت ثم أعد المحاولة.');
  }
  if (/535|534|530|authentication/i.test(raw)) {
    if (mode === 'oauth') {
      return new Error('رفض خادم Gmail ربط Google OAuth. أعد الربط عبر Google من إعدادات العلبة.');
    }
    return new Error('رفض خادم Gmail بيانات الدخول. تحقق من كلمة مرور التطبيق ومن تفعيل التحقق بخطوتين.');
  }
  const phaseLabel = phase === 'smtp' ? 'إرسال البريد' : phase === 'imap' ? 'قراءة البريد' : 'الاتصال بخادم Gmail';
  return new Error(`تعذر ${phaseLabel}: ${raw.slice(0, 260) || 'خطأ غير معروف'}`);
}

function createImapClient(email, { password, accessToken } = {}) {
  const auth = accessToken
    ? { user: email, accessToken }
    : { user: email, pass: password };
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth,
    logger: false,
    tls: { rejectUnauthorized: true },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 45000,
  });
  // ImapFlow emits 'error' events on connection issues; swallow them here because
  // failures are surfaced through rejected promises and mapped to Arabic messages.
  client.on('error', () => {});
  return client;
}

function createTransporter(email, { password, accessToken } = {}) {
  const auth = accessToken
    ? { type: 'OAuth2', user: email, accessToken }
    : { user: email, pass: password };
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 35000,
  });
}

export async function testGmailConnection({ email, appPassword, accessToken, authType }) {
  const creds = validateCredentials({ email, appPassword, accessToken, authType });
  const client = createImapClient(creds.email, creds);
  let connected = false;
  try {
    await client.connect();
    connected = true;
    await client.logout().catch(() => {});
    connected = false;
  } catch (err) {
    if (connected) await client.logout().catch(() => {});
    throw friendlyMailError(err, 'imap', creds.mode);
  }

  const transporter = createTransporter(creds.email, creds);
  try {
    await transporter.verify();
  } catch (err) {
    throw friendlyMailError(err, 'smtp', creds.mode);
  } finally {
    transporter.close();
  }
  return { ok: true, imap: true, smtp: true };
}

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));
}

function htmlToText(html) {
  return decodeEntities(
    String(html || '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<head[\s\S]*?<\/head>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|h[1-6]|blockquote)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<\/li>/gi, '')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function flattenAddresses(field) {
  const list = Array.isArray(field) ? field : field ? [field] : [];
  const out = [];
  for (const entry of list) {
    for (const item of entry?.value || []) {
      if (item?.address) out.push({ name: item.name || '', email: item.address });
    }
  }
  return out;
}

async function parseMessage(msg) {
  const parsed = await simpleParser(msg.source, { maxHtmlLengthToParse: 2_000_000 });
  const fromEntry = parsed.from?.value?.[0] || {};
  const fromEmail = String(fromEntry.address || '').trim().toLowerCase();
  const fromName = String(fromEntry.name || '').trim() || fromEmail.split('@')[0] || 'مرسل غير معروف';
  const text = parsed.text?.trim();
  const htmlText = parsed.html ? htmlToText(parsed.html) : '';
  let body = (text || htmlText || '(رسالة بدون نص)').replace(/\r\n/g, '\n').trim() || '(رسالة بدون نص)';
  if (body.length > 24000) body = `${body.slice(0, 24000)}\n[... تم اختصار نص الرسالة الطويل]`;

  const internalDate = msg.internalDate instanceof Date ? msg.internalDate : new Date(msg.internalDate || Date.now());
  const parsedDate = parsed.date instanceof Date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : internalDate;
  const messageId = String(parsed.messageId || `<gmail-uid-${msg.uid}@mizan.local>`).trim();
  const references = Array.isArray(parsed.references)
    ? parsed.references
    : parsed.references
      ? [parsed.references]
      : [];

  const rawAttachments = (parsed.attachments || []).map((a) => ({
    filename: a.filename || 'مرفق',
    size: a.size || 0,
    contentType: a.contentType || 'application/octet-stream',
    content: Buffer.isBuffer(a.content) && a.content.length ? a.content : null,
    contentId: a.contentId || null,
  }));
  const attachments = rawAttachments.map(({ content, contentId, ...meta }) => meta);

  return {
    uid: msg.uid,
    seen: Boolean(msg.flags && typeof msg.flags.has === 'function' && msg.flags.has('\\Seen')),
    internalDate: internalDate.toISOString(),
    date: parsedDate.toISOString(),
    messageId,
    inReplyTo: parsed.inReplyTo || null,
    references,
    subject: String(parsed.subject || '').trim() || '(بدون موضوع)',
    from: { name: fromName, email: fromEmail },
    to: flattenAddresses(parsed.to),
    cc: flattenAddresses(parsed.cc),
    body,
    attachments,
    rawAttachments,
  };
}

/**
 * Fetch recent and unread INBOX messages (read-only). Returns parsed records
 * and the highest UID seen; the caller decides which ones are new.
 */
export async function fetchRecentAndUnread({ email, appPassword, accessToken, authType, limit = 20 }) {
  const creds = validateCredentials({ email, appPassword, accessToken, authType });
  const safeLimit = Math.min(60, Math.max(5, Number(limit) || 20));
  const client = createImapClient(creds.email, creds);
  let connected = false;
  let loggedOut = false;
  try {
    await client.connect();
    connected = true;
    await client.mailboxOpen('INBOX', { readOnly: true });
    const total = client.mailbox.exists || 0;
    if (total === 0) {
      await client.logout().catch(() => {});
      loggedOut = true;
      return { records: [], maxUid: 0, total: 0 };
    }

    const raw = new Map();
    const query = { uid: true, source: true, flags: true, internalDate: true };
    const start = Math.max(1, total - safeLimit + 1);
    for await (const msg of client.fetch(`${start}:*`, query)) {
      raw.set(msg.uid, msg);
    }

    // Always include unread messages even if they are older than the recent window.
    let unseenUids = [];
    try {
      unseenUids = (await client.search({ unseen: true }, { uid: true })) || [];
    } catch {
      unseenUids = [];
    }
    const missing = unseenUids.slice(-25).filter((uid) => !raw.has(uid));
    for (const uid of missing) {
      for await (const msg of client.fetch(String(uid), query, { uid: true })) {
        raw.set(msg.uid, msg);
      }
    }

    const records = [];
    for (const msg of raw.values()) {
      try {
        records.push(await parseMessage(msg));
      } catch (err) {
        console.warn('[mail] تعذر تحليل رسالة Gmail uid=%s:', msg.uid, err?.message);
      }
    }
    records.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const maxUid = raw.size ? Math.max(...raw.keys()) : 0;

    await client.logout().catch(() => {});
    loggedOut = true;
    return { records, maxUid, total };
  } catch (err) {
    if (connected && !loggedOut) await client.logout().catch(() => {});
    throw friendlyMailError(err, 'imap', creds.mode);
  }
}

/** Decide which Gmail records should be imported (unread or newly arrived). */
export function selectRecordsToImport(records, lastUid) {
  const now = Date.now();
  return records.filter((rec) => {
    if (lastUid > 0) return rec.uid > lastUid || !rec.seen;
    const arrived = new Date(rec.internalDate).getTime();
    return !rec.seen || (Number.isFinite(arrived) && now - arrived <= 3 * DAY);
  });
}

export async function sendViaGmail({
  email,
  appPassword,
  accessToken,
  authType,
  displayName,
  to,
  subject,
  body,
  inReplyTo,
  references,
  attachments = [],
}) {
  const creds = validateCredentials({ email, appPassword, accessToken, authType });
  const recipient = String(to || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new Error('عنوان المستلم غير صالح.');
  }
  if (!String(subject || '').trim()) throw new Error('موضوع الرسالة فارغ.');
  if (String(body || '').trim().length < 10) throw new Error('نص الرد قصير جدًا.');

  const safeAttachments = (Array.isArray(attachments) ? attachments : [])
    .filter((a) => a && a.filename && a.content)
    .slice(0, 10)
    .map((a) => ({
      filename: String(a.filename).slice(0, 180),
      content: a.content,
      contentType: a.contentType || undefined,
    }));

  const transporter = createTransporter(creds.email, creds);
  try {
    const fromName = String(displayName || '').trim() || creds.email.split('@')[0];
    const info = await transporter.sendMail({
      from: { name: fromName, address: creds.email },
      to: recipient,
      subject: String(subject).trim(),
      text: String(body).replace(/\r\n/g, '\n'),
      inReplyTo: inReplyTo || undefined,
      references: references && references.length ? references : inReplyTo ? [inReplyTo] : undefined,
      attachments: safeAttachments.length ? safeAttachments : undefined,
    });
    return {
      messageId: info.messageId || '',
      accepted: info.accepted || [recipient],
      response: info.response || '',
      attachmentsCount: safeAttachments.length,
    };
  } catch (err) {
    throw friendlyMailError(err, 'smtp', creds.mode);
  } finally {
    transporter.close();
  }
}
