export type CategoryId =
  | 'docs'
  | 'info'
  | 'instructions'
  | 'appeal'
  | 'status'
  | 'execution'
  | 'expertise'
  | 'admin';
export type PriorityId = 'urgent' | 'high' | 'normal' | 'low';
export type ToneId = 'formal' | 'firm' | 'concise' | 'cooperative';

export interface Attachment {
  id: string;
  filename: string;
  size: number;
  contentType: string;
  hasContent: boolean;
  summary: string;
  summarySource: 'ai' | 'local' | 'manual' | null;
  summaryProvider: string | null;
  summarizedAt: string | null;
  extractedChars?: number;
  extractionMethod?: string | null;
  extractionWarning?: string | null;
  analyzedAt?: string | null;
}

export interface EmailWhatsAppState {
  key: string;
  status: 'sent' | 'simulated' | 'failed';
  channel: string;
  to: string;
  at: string;
  error?: string | null;
  notificationId?: string;
  dayDiff?: number | null;
}

export interface Email {
  id: string;
  source: 'demo' | 'gmail' | string;
  mailboxId?: string | null;
  mailboxEmail?: string | null;
  mailboxLabel?: string | null;
  gmailUid?: number;
  messageId?: string | null;
  from: { name: string; email: string; role?: string };
  to?: Array<{ name?: string; email?: string }>;
  subject: string;
  body: string;
  date: string;
  receivedAt?: string | null;
  isRead: boolean;
  gmailSeen?: boolean;
  openedAt?: string | null;
  isReplied: boolean;
  category: CategoryId;
  priority: PriorityId;
  priorityReason?: string;
  clientName?: string;
  claimNumber?: string;
  deadline?: string | null;
  action?: string;
  keyPoints?: string[];
  instructions?: string[];
  instructionsSource?: 'attachments' | 'both' | 'message' | string | null;
  summary?: string;
  company?: string;
  attachments: Attachment[];
  attachmentAnalysis?: { total: number; analyzed: number; withText: number };
  analysisSource?: 'local' | 'ai' | string;
  analyzedAt?: string;
  analysisWarning?: string | null;
  createdAt: string;
  updatedAt: string;
  whatsapp?: EmailWhatsAppState | null;
}

export interface Template {
  id: string;
  name: string;
  category: CategoryId;
  subject: string;
  body: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ArchiveItem {
  id: string;
  emailId?: string | null;
  to: string;
  toName?: string;
  subject: string;
  body: string;
  category: CategoryId;
  priority?: PriorityId | null;
  company?: string;
  kind: 'reply' | 'draft' | string;
  sent: boolean;
  delivery: 'smtp' | 'demo' | 'archive' | string;
  simulated?: boolean;
  fromEmail?: string | null;
  mailboxId?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export interface MailboxSettings {
  id: string;
  email: string;
  authType: 'appPassword' | 'oauth' | string;
  displayName: string;
  hasPassword: boolean;
  hasOAuth: boolean;
  oauthConnectedAt: string | null;
  fetchLimit: number;
  autoSyncMin: number;
  verifiedAt: string | null;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastSyncError: string | null;
  lastAdded: number;
  createdAt: string | null;
  syncing: boolean;
}

export interface GoogleOAuthSettings {
  clientId: string;
  hasClientSecret: boolean;
  redirectUri: string;
  configured: boolean;
}

export interface AiProviderSettings {
  model: string;
  baseUrl: string;
  hasKey: boolean;
  keyHint: string;
}

export interface WhatsAppSettings {
  enabled: boolean;
  phone: string;
  provider: 'auto' | 'callmebot' | 'ultramsg' | 'meta' | 'webhook' | 'simulation' | string;
  windowDays: number;
  providerIds: string[];
  windowOptions: Array<{ value: number; label: string }>;
  hasCallmebotKey: boolean;
  callmebotKeyHint: string;
  ultramsgInstanceId: string;
  hasUltramsgToken: boolean;
  ultramsgTokenHint: string;
  hasMetaToken: boolean;
  metaTokenHint: string;
  metaPhoneNumberId: string;
  webhookUrl: string;
  hasWebhookToken: boolean;
  webhookTokenHint: string;
  configuredChannels: string[];
  activeChannel: string;
  activeChannelLabel: string;
  simulated: boolean;
  ready: boolean;
  linked?: WhatsAppLinkedStatus;
}

export interface WhatsAppLinkedStatus {
  status: 'disconnected' | 'connecting' | 'qr' | 'connected' | 'error' | string;
  connected: boolean;
  hasSavedSession: boolean;
  qrDataUrl: string | null;
  qrUpdatedAt?: string | null;
  error: string | null;
  me: { id: string | null; name: string | null; phone: string | null } | null;
  connectedAt: string | null;
  updatedAt?: string;
}

export interface Preferences {
  signature: string;
  defaultTone: ToneId;
  autoAnalyze: boolean;
}

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: 'pending' | 'approved' | 'rejected' | string;
  isAdmin: boolean;
  mode?: string;
}

export interface SupabaseSettings {
  url: string;
  hasAnonKey: boolean;
  anonKeyHint: string;
  adminEmail: string;
  enabled: boolean;
}

export interface Settings {
  mailboxes: MailboxSettings[];
  googleOAuth: GoogleOAuthSettings;
  ai: {
    activeProvider: string;
    providers: Record<string, AiProviderSettings>;
  };
  whatsapp: WhatsAppSettings;
  preferences: Preferences;
}

export interface ProviderCatalogItem {
  id: string;
  name: string;
  nameEn: string;
  kind: string;
  free: boolean;
  needsKey: boolean;
  defaultModel: string;
  models: string[];
  defaultBaseUrl: string;
  description: string;
  note: string;
  keyUrl: string;
}

export interface MailboxSyncState {
  running: boolean;
  lastSyncAt: string | null;
  lastAttemptAt: string | null;
  lastSyncError: string | null;
  lastAdded: number;
}

export interface SyncStatus {
  running: boolean;
  runningAll: boolean;
  runningIds: string[];
  mailboxes: Record<string, MailboxSyncState>;
  autoSyncEnabled: boolean;
  serverTime: string;
}

export interface NotificationItem {
  id: string;
  emailId: string | null;
  emailSubject: string;
  company?: string;
  clientName?: string;
  claimNumber?: string;
  deadline?: string | null;
  dayDiff?: number | null;
  key?: string | null;
  status: 'sent' | 'simulated' | 'failed';
  channel: string;
  to: string;
  message: string;
  error?: string | null;
  detail?: string | null;
  trigger?: string;
  createdAt: string;
}

export interface SweepProcessed {
  emailId: string;
  subject?: string;
  status: string;
  channel?: string;
  simulated?: boolean;
  error?: string | null;
  notificationId?: string | null;
  to?: string | null;
}

export interface SweepSummary {
  ok?: boolean;
  skipped?: boolean;
  sent: number;
  simulated: number;
  failed: number;
  remaining?: number;
  processed: SweepProcessed[];
}

export interface MetaInfo {
  categoryLabels: Record<string, string>;
  priorityLabels: Record<string, string>;
  serverTime: string;
  demoMode: boolean;
}

export interface BootstrapData {
  emails: Email[];
  templates: Template[];
  archive: ArchiveItem[];
  settings: Settings;
  providerCatalog: ProviderCatalogItem[];
  sync: SyncStatus;
  notifications: NotificationItem[];
  currentUser?: AuthUser;
  meta: MetaInfo;
}

export interface DraftResult {
  subject: string;
  body: string;
  source: 'ai' | 'local' | string;
  provider: string | null;
  language?: 'ar' | 'fr';
  warning?: string | null;
}

export interface SendResult {
  ok: boolean;
  delivery: string;
  simulated: boolean;
  message: string;
  email: Email;
  archiveItem: ArchiveItem;
}

export interface NotifyResult {
  ok: boolean;
  status: string;
  skipped?: boolean;
  duplicate?: boolean;
  eligible?: boolean;
  channel?: string;
  simulated?: boolean;
  error?: string | null;
  reason?: string;
  message: string;
  to?: string;
  email: Email;
  settings: Settings;
  notifications: NotificationItem[];
}
