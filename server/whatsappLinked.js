import fs from 'node:fs';
import path from 'node:path';
import QRCode from 'qrcode';
import pino from 'pino';
import {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  DisconnectReason,
  Browsers,
} from '@whiskeysockets/baileys';
import { fileURLToPath } from 'node:url';
import { nowIso } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Free, fully automatic WhatsApp channel: links this PC as a WhatsApp "linked
 * device" by scanning a QR code once (WhatsApp on the phone > Linked devices).
 * Alerts are then sent straight from the user's own WhatsApp account, with no
 * third-party gateway, no API key and no subscription.
 */

const AUTH_DIR = path.join(__dirname, 'data', 'whatsapp-linked');

const state = {
  status: 'disconnected', // disconnected | connecting | qr | connected | error
  qrDataUrl: null,
  qrUpdatedAt: null,
  error: null,
  me: null,
  connectedAt: null,
  updatedAt: nowIso(),
};

let sock = null;
let starting = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let manualClose = false;

function delay(ms) {
  return new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    if (typeof t.unref === 'function') t.unref();
  });
}

function patchState(patch) {
  Object.assign(state, patch, { updatedAt: nowIso() });
}

function hasSavedSession() {
  try {
    return fs.existsSync(path.join(AUTH_DIR, 'creds.json'));
  } catch {
    return false;
  }
}

function clearAuthDir() {
  try {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

export function publicLinkedStatus({ includeQr = true } = {}) {
  return {
    status: state.status,
    connected: state.status === 'connected',
    hasSavedSession: hasSavedSession(),
    qrDataUrl: includeQr && state.status === 'qr' ? state.qrDataUrl : null,
    qrUpdatedAt: state.status === 'qr' ? state.qrUpdatedAt : null,
    error: state.error,
    me: state.me,
    connectedAt: state.connectedAt,
    updatedAt: state.updatedAt,
  };
}

function scheduleReconnect(immediate = false) {
  if (manualClose) return;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectAttempts += 1;
  const wait = immediate ? 300 : Math.min(15000, 1500 * reconnectAttempts);
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    startSocket().catch(() => {
      // handleUpdate / startSocket already recorded the error
    });
  }, wait);
  if (typeof reconnectTimer.unref === 'function') reconnectTimer.unref();
}

async function openSocket() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const { state: authState, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const logger = pino({ level: 'silent' });
  let version;
  try {
    const latest = await fetchLatestBaileysVersion();
    if (latest?.version) version = latest.version;
  } catch {
    // fall back to the bundled protocol version
  }

  const socket = makeWASocket({
    auth: {
      creds: authState.creds,
      keys: makeCacheableSignalKeyStore(authState.keys, logger),
    },
    version,
    logger,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false,
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    emitOwnEvents: false,
  });

  sock = socket;
  patchState({ status: 'connecting', error: null, qrDataUrl: null, qrUpdatedAt: null });

  socket.ev.on('creds.update', () => {
    Promise.resolve(saveCreds()).catch(() => {});
  });

  socket.ev.on('connection.update', (update) => {
    void handleUpdate(socket, update).catch(() => {});
  });

  return socket;
}

async function handleUpdate(socket, update) {
  if (socket !== sock) return;
  const { connection, lastDisconnect, qr } = update;

  if (qr) {
    try {
      const dataUrl = await QRCode.toDataURL(qr, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 300,
      });
      if (socket === sock) {
        patchState({ status: 'qr', qrDataUrl: dataUrl, qrUpdatedAt: nowIso(), error: null });
      }
    } catch {
      // keep waiting for the next QR refresh
    }
  }

  if (connection === 'open') {
    reconnectAttempts = 0;
    const user = socket.user || {};
    const phone = String(user.id || '').split(':')[0].split('@')[0] || null;
    patchState({
      status: 'connected',
      qrDataUrl: null,
      qrUpdatedAt: null,
      error: null,
      connectedAt: nowIso(),
      me: { id: user.id || null, name: user.name || null, phone },
    });
    console.log(`[whatsapp-linked] connected as ${user.name || phone || 'WhatsApp user'}`);
    return;
  }

  if (connection === 'close') {
    const err = lastDisconnect?.error;
    const code = err?.output?.statusCode ?? err?.statusCode;
    const loggedOut = code === DisconnectReason.loggedOut || code === DisconnectReason.forbidden;
    const restartRequired = code === DisconnectReason.restartRequired;

    if (sock === socket) sock = null;

    if (loggedOut) {
      clearAuthDir();
      patchState({
        status: 'disconnected',
        qrDataUrl: null,
        qrUpdatedAt: null,
        me: null,
        connectedAt: null,
        error: 'انتهى الربط أو تم فصله من الهاتف. أعد الربط بمسح رمز QR جديد.',
      });
      return;
    }

    if (manualClose) {
      patchState({ status: 'disconnected', qrDataUrl: null, qrUpdatedAt: null, error: null });
      return;
    }

    patchState({ qrDataUrl: null, qrUpdatedAt: null, status: 'connecting' });
    scheduleReconnect(restartRequired);
  }
}

function startSocket() {
  if (sock && ['connected', 'qr', 'connecting'].includes(state.status)) {
    return Promise.resolve(sock);
  }
  if (!starting) {
    starting = openSocket()
      .catch((err) => {
        patchState({
          status: 'error',
          qrDataUrl: null,
          error: `تعذر الاتصال بواتساب: ${err?.message || 'خطأ غير معروف'}`,
        });
        throw err;
      })
      .finally(() => {
        starting = null;
      });
  }
  return starting;
}

async function waitForSocket(timeoutMs, accept = ['qr', 'connected']) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (state.status === 'error') break;
    if (accept.includes(state.status) && state.status !== 'connected') break;
    if (accept.includes(state.status) && sock) break;
    await delay(200);
  }
  return state.status;
}

/** Starts the linking flow (or reuses an existing open session) and returns
 *  the status including a fresh QR data URL when scanning is required. */
export async function startWhatsAppLinked() {
  manualClose = false;
  if (!sock || !['connected', 'qr', 'connecting'].includes(state.status)) {
    try {
      await startSocket();
    } catch {
      return publicLinkedStatus();
    }
  }
  if (state.status !== 'connected' && state.status !== 'qr') {
    await waitForSocket(20000, ['qr', 'connected']);
  }
  return publicLinkedStatus();
}

/** Reconnect automatically at server boot when a linked session already exists. */
export function initWhatsAppLinked() {
  if (!hasSavedSession()) return;
  if (sock || starting) return;
  manualClose = false;
  reconnectAttempts = 0;
  startSocket().catch(() => {});
}

/** Unlinks the device and removes the local credentials. */
export async function logoutWhatsAppLinked() {
  manualClose = true;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const current = sock;
  sock = null;
  if (current) {
    try {
      await Promise.race([
        current.logout(),
        delay(3000),
      ]);
    } catch {
      // already closed
    }
  }
  clearAuthDir();
  patchState({
    status: 'disconnected',
    qrDataUrl: null,
    qrUpdatedAt: null,
    error: null,
    me: null,
    connectedAt: null,
  });
  // allow future linking again
  manualClose = false;
  return publicLinkedStatus();
}

/** Sends a WhatsApp text message from the linked account. */
export async function sendLinkedWhatsApp({ phone, text }) {
  const digits = String(phone || '').replace(/[^\d]/g, '');
  if (!digits) throw new Error('رقم واتساب المستقبل غير محدد.');

  let socket = state.status === 'connected' ? sock : null;

  if (!socket && hasSavedSession()) {
    manualClose = false;
    try {
      await startSocket();
    } catch {
      // reported below
    }
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline && !socket) {
      if (state.status === 'connected' && sock) socket = sock;
      else await delay(250);
    }
  }

  if (!socket) {
    throw new Error('واتساب المرتبط غير متصل. اذهب إلى الإعدادات ← إشعارات واتساب، اختر قناة «واتساب المرتبط» واضغط «ربط واتساب» ثم امسح رمز QR من هاتفك.');
  }

  const jid = `${digits}@s.whatsapp.net`;
  const sent = await socket.sendMessage(jid, { text });
  if (!sent?.key?.id) throw new Error('لم يؤكد واتساب إرسال الإشعار.');
  return { detail: 'WhatsApp المرتبط (مباشرة من رقمك)', messageId: sent.key.id };
}
