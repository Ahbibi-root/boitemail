import type {
  ArchiveItem,
  Attachment,
  BootstrapData,
  CategoryId,
  DraftResult,
  Email,
  MailboxSettings,
  NotificationItem,
  NotifyResult,
  SendResult,
  Settings,
  SweepSummary,
  SyncStatus,
  Template,
  ToneId,
  WhatsAppLinkedStatus,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

type Json = Record<string, unknown>;

async function request<T>(path: string, options: RequestInit = {}, { silent401 = false } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
    });
  } catch {
    throw new ApiError('تعذر الاتصال بالخادم المحلي. تأكد من أن التطبيق يعمل ثم أعد المحاولة.', 0);
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    if (res.status === 401 && !silent401) {
      window.dispatchEvent(new CustomEvent('mizan:unauthorized'));
    }
    const message =
      (data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : '') ||
      (res.status === 401 ? 'انتهت الجلسة. سجّل الدخول من جديد.' : `حدث خطأ غير متوقع (${res.status}).`);
    throw new ApiError(message, res.status);
  }
  return data as T;
}

function jsonBody(payload: Json): RequestInit {
  return { method: 'POST', body: JSON.stringify(payload) };
}

/* ---------------------------------- auth ---------------------------------- */

export const api = {
  listSenders: () => request<{ senders: any[]; suggestions: any[] }>('/api/senders'),
  saveSender: (payload: { email: string; name?: string; phone?: string; company?: string; department?: string; notes?: string }) =>
    request<{ sender: any; created: boolean }>('/api/senders', jsonBody(payload)),
  updateSender: (id: string, payload: { email?: string; name?: string; phone?: string; company?: string; department?: string; notes?: string }) =>
    request<{ sender: any }>(`/api/senders/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  deleteSender: (id: string) => request<{ ok: boolean }>(`/api/senders/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  authState: () => request<{ ok: boolean; mode: 'supabase' | 'local'; supabaseEnabled: boolean; hasLocalUsers: boolean; needsSetup: boolean }>('/api/auth/state', {}, { silent401: true }),
  register: (payload: { name: string; email: string; phone: string; password: string }) =>
    request<{ ok: boolean; pending: boolean; user: any }>('/api/auth/register', jsonBody(payload)),
  login: (password: string) =>
    request<{ ok: boolean; user?: any }>('/api/auth/login', jsonBody({ password }), { silent401: true }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () => request<{ ok: boolean; user: any }>('/api/auth/me', {}, { silent401: true }),
  adminUsers: () => request<{ users: any[]; mode: string }>('/api/admin/users'),
  adminApproveUser: (id: string) => request<{ ok: boolean; user: any }>(`/api/admin/users/${encodeURIComponent(id)}/approve`, { method: 'POST' }),
  adminRejectUser: (id: string) => request<{ ok: boolean; user: any }>(`/api/admin/users/${encodeURIComponent(id)}/reject`, { method: 'POST' }),
  adminDeleteUser: (id: string) => request<{ ok: boolean }>(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveSupabaseSettings: (payload: { url?: string; anonKey?: string; adminEmail?: string }) =>
    request<{ ok: boolean; settings: Settings }>('/api/settings/supabase', { method: 'PUT', body: JSON.stringify(payload) }),

  bootstrap: () => request<BootstrapData>('/api/bootstrap'),

  /* --------------------------------- emails -------------------------------- */

  emails: () => request<{ emails: Email[]; sync: SyncStatus }>('/api/emails'),

  patchEmail: (
    id: string,
    patch: Partial<{
      isRead: boolean;
      isReplied: boolean;
      markOpened: boolean;
      category: CategoryId;
      priority: string;
      deadline: string | null;
      clientName: string;
      claimNumber: string;
      priorityReason: string;
    }>,
  ) =>
    request<{ email: Email; whatsapp?: { status: string; ok?: boolean; skipped?: boolean; duplicate?: boolean; channel?: string; error?: string | null; reason?: string; eligible?: boolean } | null }>(
      `/api/emails/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    ),

  analyzeEmail: (id: string) =>
    request<{
      email: Email;
      warning: string | null;
      source: string;
      whatsapp?: { status: string; ok?: boolean; channel?: string; simulated?: boolean; error?: string | null; reason?: string } | null;
    }>(`/api/emails/${encodeURIComponent(id)}/analyze`, { method: 'POST' }),

  draftEmail: (id: string, payload: { tone: ToneId; instructions?: string; templateId?: string | null; language?: 'ar' | 'fr' }) =>
    request<DraftResult>(`/api/emails/${encodeURIComponent(id)}/draft`, jsonBody(payload)),

  sendEmail: (
    id: string,
    payload: { to: string; subject: string; body: string; mailboxId?: string; confirmed: true; attachments?: { name: string; contentType: string; contentBase64: string }[] },
  ) => request<SendResult>(`/api/emails/${encodeURIComponent(id)}/send`, jsonBody(payload)),

  notifyEmail: (id: string, force = true) =>
    request<NotifyResult>(`/api/emails/${encodeURIComponent(id)}/notify`, jsonBody({ force })),

  deleteEmail: (id: string) =>
    request<{ ok: boolean; id: string }>(`/api/emails/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  bulkDeleteEmails: (ids: string[]) =>
    request<{ ok: boolean; removed: string[]; count: number }>('/api/emails/bulk-delete', jsonBody({ ids })),

  attachmentUrl: (emailId: string, attachmentId: string, download = false) =>
    `/api/emails/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachmentId)}/content${download ? '?download=1' : ''}`,

  summarizeAttachment: (emailId: string, attachmentId: string, payload: { text: string; force?: boolean }) =>
    request<{ attachment: Attachment; cached: boolean; warning: string | null }>(
      `/api/emails/${encodeURIComponent(emailId)}/attachments/${encodeURIComponent(attachmentId)}/summary`,
      jsonBody(payload),
    ),

  /* ------------------------------- templates ------------------------------- */

  createTemplate: (payload: { name: string; category: CategoryId; subject: string; body: string }) =>
    request<{ template: Template }>('/api/templates', jsonBody(payload)),
  updateTemplate: (id: string, payload: Partial<{ name: string; category: CategoryId; subject: string; body: string }>) =>
    request<{ template: Template }>(`/api/templates/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),
  deleteTemplate: (id: string) =>
    request<{ ok: boolean }>(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /* -------------------------------- archive -------------------------------- */

  archive: () => request<{ archive: ArchiveItem[] }>('/api/archive'),
  createArchive: (payload: {
    emailId?: string | null;
    to: string;
    toName?: string;
    subject: string;
    body: string;
    category?: CategoryId;
    company?: string;
    kind?: 'draft' | 'reply';
    fromEmail?: string;
    mailboxId?: string | null;
  }) => request<{ item: ArchiveItem }>('/api/archive', jsonBody(payload)),
  deleteArchive: (id: string) =>
    request<{ ok: boolean }>(`/api/archive/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /* ------------------------------- preferences ----------------------------- */

  updatePreferences: (payload: Partial<{ signature: string; defaultTone: ToneId; autoAnalyze: boolean }>) =>
    request<{ settings: Settings }>('/api/settings/preferences', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  /* ----------------------------------- AI ---------------------------------- */

  setActiveAi: (providerId: string) =>
    request<{ settings: Settings }>('/api/settings/ai/active', { method: 'PUT', body: JSON.stringify({ providerId }) }),

  saveAiProvider: (
    providerId: string,
    payload: { apiKey?: string; model?: string; baseUrl?: string; clearKey?: boolean },
  ) =>
    request<{ settings: Settings; note: string | null }>(`/api/settings/ai/${encodeURIComponent(providerId)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  testAiProvider: (providerId: string, payload: { apiKey?: string; model?: string; baseUrl?: string }) =>
    request<{ ok: boolean; message: string; latencyMs?: number; model?: string; reply?: string }>(
      `/api/settings/ai/${encodeURIComponent(providerId)}/test`,
      jsonBody(payload),
    ),

  /* --------------------------------- OAuth --------------------------------- */

  saveGoogleOAuth: (payload: { clientId?: string; clientSecret?: string; clearClientSecret?: boolean }) =>
    request<{ ok: boolean; settings: Settings }>('/api/settings/google-oauth', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  startGoogleOAuth: (payload: {
    purpose?: 'add' | 'reconnect';
    email?: string;
    mailboxId?: string;
    displayName?: string;
    fetchLimit?: number;
    autoSyncMin?: number;
  }) =>
    request<{ ok: boolean; state: string; url: string; redirectUri: string }>(
      '/api/oauth/google/start',
      jsonBody(payload),
    ),

  googleOAuthStatus: (state: string) =>
    request<{
      ok: boolean;
      status: 'pending' | 'success' | 'error' | 'expired';
      error?: string;
      email?: string;
      mailbox?: MailboxSettings | null;
      settings?: Settings;
    }>(`/api/oauth/google/status?state=${encodeURIComponent(state)}`),

  cancelGoogleOAuth: (state: string) =>
    request<{ ok: boolean }>('/api/oauth/google/cancel', jsonBody({ state })),

  /* -------------------------------- mailboxes ------------------------------ */

  createMailbox: (payload: {
    email: string;
    appPassword: string;
    displayName?: string;
    fetchLimit?: number;
    autoSyncMin?: number;
  }) => request<{ mailbox: unknown; settings: Settings }>('/api/mailboxes', jsonBody(payload)),

  updateMailbox: (
    id: string,
    payload: Partial<{ email: string; appPassword: string; displayName: string; fetchLimit: number; autoSyncMin: number }>,
  ) =>
    request<{ mailbox: unknown; settings: Settings }>(`/api/mailboxes/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  deleteMailbox: (id: string) =>
    request<{ ok: boolean; settings: Settings }>(`/api/mailboxes/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  testMailbox: (id: string) =>
    request<{ ok: boolean; message: string; mailbox: unknown; settings: Settings }>(
      `/api/mailboxes/${encodeURIComponent(id)}/test`,
      { method: 'POST' },
    ),

  syncMailbox: (id: string) =>
    request<{
      ok: boolean;
      result: { ok: boolean; error?: string; added?: number; whatsapp?: SweepSummary | null };
      emails: Email[];
      settings: Settings;
      sync: SyncStatus;
    }>(`/api/mailboxes/${encodeURIComponent(id)}/sync`, { method: 'POST' }),

  syncAll: () =>
    request<{
      ok: boolean;
      error?: string;
      busy?: boolean;
      results: Array<{ ok: boolean; name?: string; email?: string; added?: number; error?: string; whatsapp?: SweepSummary | null }>;
      emails: Email[];
      settings: Settings;
      sync: SyncStatus;
    }>('/api/sync', { method: 'POST' }),

  syncStatus: () => request<{ sync: SyncStatus }>('/api/sync/status'),

  /* -------------------------------- WhatsApp ------------------------------- */

  saveWhatsApp: (payload: Record<string, unknown>) =>
    request<{
      ok: boolean;
      settings: Settings;
      whatsapp: Settings['whatsapp'];
      notifications: NotificationItem[];
      sweep: SweepSummary | null;
    }>('/api/settings/whatsapp', { method: 'PUT', body: JSON.stringify(payload) }),

  testWhatsApp: (phone?: string) =>
    request<{
      ok: boolean;
      status: string;
      simulated: boolean;
      channel: string;
      message: string;
      notifications: NotificationItem[];
      settings: Settings;
    }>('/api/whatsapp/test', jsonBody(phone ? { phone } : {})),

  whatsappNotifications: () =>
    request<{ notifications: NotificationItem[]; settings: Settings }>('/api/whatsapp/notifications'),

  linkedWhatsAppStatus: () =>
    request<{ ok: boolean; linked: WhatsAppLinkedStatus; settings: Settings }>('/api/whatsapp/linked/status'),

  startLinkedWhatsApp: () =>
    request<{ ok: boolean; linked: WhatsAppLinkedStatus; settings: Settings }>('/api/whatsapp/linked/start', {
      method: 'POST',
      body: '{}',
    }),

  logoutLinkedWhatsApp: () =>
    request<{ ok: boolean; linked: WhatsAppLinkedStatus; settings: Settings }>('/api/whatsapp/linked/logout', {
      method: 'POST',
      body: '{}',
    }),

};
