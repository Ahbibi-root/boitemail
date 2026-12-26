import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildSeedDb } from './seed.js';
import { MODEL_DOC_TEMPLATES } from './modelTemplates.js';
import { PROVIDER_DEFAULTS } from './ai.js';
import { WHATSAPP_DEFAULTS } from './whatsapp.js';
import { DATA_DIR } from './dataDir.js';

export { DATA_DIR };

const DB_FILE = path.join(DATA_DIR, 'db.json');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

let dbCache = null;
let configCache = null;

export function defaultConfig() {
  const providers = {};
  for (const [id, def] of Object.entries(PROVIDER_DEFAULTS)) {
    providers[id] = { apiKey: '', model: def.defaultModel || '', baseUrl: '' };
  }
  return {
    mailboxes: [],
    googleOAuth: {
      clientId: '',
      clientSecret: '',
    },
    ai: {
      activeProvider: 'local',
      providers,
    },
    whatsapp: { ...WHATSAPP_DEFAULTS },
    preferences: {
      signature: '',
      defaultTone: 'formal',
      autoAnalyze: true,
    },
    supabase: {
      url: '',
      anonKey: '',
      adminEmail: '',
    },
  };
}

export function mailboxDefaults(overrides = {}) {
  return {
    id: `mbx-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    email: '',
    authType: 'appPassword',
    appPassword: '',
    oauth: null,
    displayName: '',
    fetchLimit: 20,
    autoSyncMin: 2,
    lastUid: 0,
    verifiedAt: null,
    lastSyncAt: null,
    lastAttemptAt: null,
    lastSyncError: null,
    lastAdded: 0,
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}

/** Recursively fill missing keys from defaults without overriding stored values. */
function mergeDefaults(defaults, loaded) {
  if (Array.isArray(defaults)) return Array.isArray(loaded) ? loaded : defaults;
  if (defaults && typeof defaults === 'object') {
    const out = {};
    const src = loaded && typeof loaded === 'object' ? loaded : {};
    for (const key of Object.keys(defaults)) {
      out[key] = mergeDefaults(defaults[key], src[key]);
    }
    // keep extra keys (e.g. provider entries added by user in the future)
    for (const key of Object.keys(src)) {
      if (!(key in out)) out[key] = src[key];
    }
    return out;
  }
  return loaded === undefined ? defaults : loaded;
}

function atomicWrite(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function loadDb() {
  if (dbCache) return dbCache;
  if (fs.existsSync(DB_FILE)) {
    try {
      dbCache = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      if (!Array.isArray(dbCache.emails)) throw new Error('bad db shape');
    } catch (err) {
      console.warn('[store] تعذرت قراءة قاعدة البيانات، سيتم إنشاء بيانات جديدة:', err.message);
      dbCache = null;
    }
  }
  if (!dbCache) {
    dbCache = buildSeedDb();
    saveDb();
  }
  if (!Array.isArray(dbCache.templates)) dbCache.templates = [];
  if (!Array.isArray(dbCache.archive)) dbCache.archive = [];
  if (!Array.isArray(dbCache.notifications)) dbCache.notifications = [];
  if (!Array.isArray(dbCache.senders)) dbCache.senders = [];

  // Merge model-doc templates (idempotent) so they are saved/available even for existing DBs.
  let mergedTemplates = false;
  const existingTplIds = new Set(dbCache.templates.map((t) => t?.id).filter(Boolean));
  const stamp = new Date().toISOString();
  for (const tpl of MODEL_DOC_TEMPLATES) {
    if (existingTplIds.has(tpl.id)) continue;
    dbCache.templates.push({ ...tpl, createdAt: stamp, updatedAt: stamp });
    mergedTemplates = true;
  }
  if (mergedTemplates) saveDb();

  return dbCache;
}

export function saveDb() {
  if (!dbCache) return;
  atomicWrite(DB_FILE, dbCache);
}

export function loadConfig() {
  if (configCache) return configCache;
  const defaults = defaultConfig();
  let loaded = null;
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      loaded = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
    } catch (err) {
      console.warn('[store] تعذرت قراءة الإعدادات، سيتم استخدام الإعدادات الافتراضية:', err.message);
    }
  }
  configCache = mergeDefaults(defaults, loaded);

  // Migration from the earlier single-mailbox layout (`config.gmail`).
  const legacy = loaded?.gmail;
  if ((!Array.isArray(configCache.mailboxes) || configCache.mailboxes.length === 0) && legacy?.email) {
    configCache.mailboxes = [
      mailboxDefaults({
        id: 'mbx-migrated',
        email: String(legacy.email).trim(),
        appPassword: legacy.appPassword || '',
        displayName: legacy.displayName || 'يحيى سعدي',
        fetchLimit: legacy.fetchLimit || 20,
        autoSyncMin: legacy.autoSyncMin ?? 2,
        lastUid: legacy.lastUid || 0,
        verifiedAt: legacy.verifiedAt || null,
        lastSyncAt: legacy.lastSyncAt || null,
        lastAttemptAt: legacy.lastAttemptAt || null,
        lastSyncError: legacy.lastSyncError || null,
        lastAdded: legacy.lastAdded || 0,
      }),
    ];
    delete configCache.gmail;
    saveConfig();
  } else if (Array.isArray(configCache.mailboxes)) {
    configCache.mailboxes = configCache.mailboxes.map((mb) => mergeDefaults(mailboxDefaults(), mb));
  }

  if (!fs.existsSync(CONFIG_FILE)) saveConfig();
  return configCache;
}

export function saveConfig() {
  if (!configCache) return;
  atomicWrite(CONFIG_FILE, configCache);
}

export function newId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function nowIso() {
  return new Date().toISOString();
}


const USERS_FILE = path.join(DATA_DIR, 'users.json');

export function loadUsers() {
  if (!fs.existsSync(USERS_FILE)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

export function saveUsers(users) {
  atomicWrite(USERS_FILE, Array.isArray(users) ? users : []);
}

export function getLocalPassword() {
  const env = (process.env.APP_PASSWORD || '').trim();
  if (env) return env;
  try {
    const file = path.join(DATA_DIR, 'password.txt');
    if (fs.existsSync(file)) {
      const v = fs.readFileSync(file, 'utf8').trim();
      if (v) return v;
    }
  } catch {}
  return '';
}
