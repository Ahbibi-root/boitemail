import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BellRing,
  Bot,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Mail,
  KeyRound,
  Link2,
  Loader2,
  MailPlus,
  MessageCircle,
  Pencil,
  Play,
  Plug,
  QrCode,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TestTube2,
  Trash2,
  Unplug,
  Users,
  UserCheck,
  UserX,
  Shield,
  Variable,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useApp } from '../AppContext';
import type { AiProviderSettings, MailboxSettings, NotificationItem, Settings, WhatsAppLinkedStatus } from '../types';
import {
  CATEGORY_LABELS,
  GMAIL_APP_PASSWORD_URL,
  TONE_LABELS,
  TONE_ORDER,
  WHATSAPP_PROVIDER_HINTS,
  WHATSAPP_PROVIDER_LABELS,
} from '../constants';
import { cn, formatDateTime, formatRelative, truncate } from '../utils';

type TabId = 'mailboxes' | 'whatsapp' | 'ai' | 'preferences' | 'users';

const TABS: Array<{ id: TabId; label: string; icon: typeof Mail }> = [
  { id: 'mailboxes', label: 'علب Gmail', icon: Mail },
  { id: 'whatsapp', label: 'إشعارات واتساب', icon: MessageCircle },
  { id: 'ai', label: 'الذكاء الاصطناعي', icon: Bot },
  { id: 'preferences', label: 'التفضيلات', icon: SlidersHorizontal },
  { id: 'users', label: 'المستخدمون', icon: Users },
];


export function SettingsPage() {
  const { settings, setSettings, setNotifications, toast, mergeNotifications, currentUser } = useApp();
  const [tab, setTab] = useState<TabId>('mailboxes');

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">ضبط المنصة</span>
          <h1>الإعدادات</h1>
          <p className="page-sub">علب البريد، إشعارات واتساب، محركات الذكاء الاصطناعي، وتفضيلات الصياغة</p>
        </div>
      </header>

      <div className="settings-layout">
        <nav className="settings-nav card" aria-label="أقسام الإعدادات">
          {TABS.filter(({id}) => id !== 'users' || currentUser?.isAdmin).map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              className={cn('settings-tab', tab === id && 'active')}
              onClick={() => setTab(id)}
            >
              <Icon size={18} />
              <span>{label}</span>
                {id === 'whatsapp' && <i className={cn('status-dot', settings.whatsapp.enabled ? (settings.whatsapp.simulated ? 'amber' : 'green') : 'muted')} />}
            </button>
          ))}
        </nav>

        <div className="settings-content">
          {tab === 'mailboxes' && <MailboxesSection settings={settings} setSettings={setSettings} toast={toast} />}
          {tab === 'whatsapp' && (
            <WhatsAppSection
              settings={settings}
              setSettings={setSettings}
              setNotifications={setNotifications}
              mergeNotifications={mergeNotifications}
              toast={toast}
            />
          )}
          {tab === 'ai' && <AiSection settings={settings} setSettings={setSettings} toast={toast} />}
            {tab === 'preferences' && <PreferencesSection settings={settings} setSettings={setSettings} toast={toast} />}
          {tab === 'users' && currentUser?.isAdmin && <AdminUsersSection settings={settings} setSettings={setSettings} toast={toast} currentUser={currentUser} />}
        </div>
      </div>
    </div>
  );
}

/* ========================================================================== */
/*                                 Mailboxes                                  */
/* ========================================================================== */

interface MailboxesProps {
  settings: Settings;
  setSettings: React.Dispatch<React.SetStateAction<Settings | null>>;
  toast: (text: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}

function MailboxesSection({ settings, setSettings, toast }: MailboxesProps) {
  const { setEmails } = useApp();
  const mailboxes = settings.mailboxes;
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [fetchLimit, setFetchLimit] = useState(20);
  const [autoSyncMin, setAutoSyncMin] = useState(2);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [editId, setEditId] = useState<string | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [editName, setEditName] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const setBusyFor = (id: string, action: string | null) =>
    setBusy((prev) => {
      const next = { ...prev };
      if (action) next[id] = action;
      else delete next[id];
      return next;
    });

  const submitAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return toast('أدخل عنوان Gmail.', 'warning');
    if (!appPassword.trim()) return toast('أدخل كلمة مرور التطبيق (App Password).', 'warning');
    setAdding(true);
    try {
      const res = await api.createMailbox({ email: email.trim(), appPassword: appPassword.trim(), displayName: displayName.trim(), fetchLimit, autoSyncMin });
      setSettings(res.settings);
      setEmail('');
      setDisplayName('');
      setAppPassword('');
      setShowAdd(false);
      toast('أُضيفت علبة Gmail. اختبر الاتصال ثم شغّل المزامنة.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر إضافة العلبة.', 'error');
    } finally {
      setAdding(false);
    }
  };

  const saveEdit = async (mb: MailboxSettings) => {
    setBusyFor(mb.id, 'save');
    try {
      const payload: Record<string, string> = { displayName: editName };
      if (editPassword.trim()) payload.appPassword = editPassword.trim();
      const res = await api.updateMailbox(mb.id, payload as never);
      setSettings(res.settings);
      setEditId(null);
      setEditPassword('');
      toast('حُدّثت إعدادات العلبة.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر تحديث العلبة.', 'error');
    } finally {
      setBusyFor(mb.id, null);
    }
  };

  const remove = async (mb: MailboxSettings) => {
    if (!window.confirm(`هل تريد حذف علبة ${mb.email} من المزامنة؟ (لن تُحذف الرسائل من Gmail)`)) return;
    setBusyFor(mb.id, 'delete');
    try {
      const res = await api.deleteMailbox(mb.id);
      setSettings(res.settings);
      toast('حُذفت العلبة من المنصة.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حذف العلبة.', 'error');
    } finally {
      setBusyFor(mb.id, null);
    }
  };

  const test = async (mb: MailboxSettings) => {
    setBusyFor(mb.id, 'test');
    try {
      const res = await api.testMailbox(mb.id);
      setSettings(res.settings);
      toast(res.message || 'تم الاتصال بـ Gmail بنجاح.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'فشل اختبار الاتصال.', 'error');
    } finally {
      setBusyFor(mb.id, null);
    }
  };

  const sync = async (mb: MailboxSettings) => {
    setBusyFor(mb.id, 'sync');
    try {
      const res = await api.syncMailbox(mb.id);
      setSettings(res.settings);
      setEmails(res.emails);
      if (res.ok) toast(`تمت المزامنة: ${res.result.added || 0} رسالة جديدة.`, 'success');
      else toast(res.result.error || 'تعذرت المزامنة.', 'warning');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذرت المزامنة.', 'error');
    } finally {
      setBusyFor(mb.id, null);
    }
  };

  return (
    <div className="settings-panel">
      <section className="card settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">المزامنة مع Gmail</span>
            <h2>علب البريد المتصلة</h2>
            <p>تُقرأ الرسائل غير المقروءة والجديدة من INBOX فقط، ويُرسل الرد من نفس العلبة بعد تأكيدك النهائي.</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? <X size={16} /> : <MailPlus size={16} />}
            {showAdd ? 'إلغاء' : 'إضافة علبة Gmail'}
          </button>
        </div>

        {showAdd && (
          <form className="mailbox-form" onSubmit={submitAdd}>
            <div className="field-row">
              <div className="field">
                <label htmlFor="mb-email">عنوان Gmail</label>
                <input id="mb-email" dir="ltr" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="cabinet@gmail.com" autoComplete="off" />
              </div>
              <div className="field">
                <label htmlFor="mb-name">الاسم المعروض (اختياري)</label>
                <input id="mb-name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="المكتب — فرع الدار البيضاء" />
              </div>
            </div>
            <div className="notice" style={{marginBottom:12}}>
              <strong>ما يلزم فعله (على حساب Gmail):</strong>
              <ol style={{margin:'8px 0 0', paddingInlineStart:18, lineHeight:1.9}}>
                <li>تفعيل <strong>التحقق بخطوتين</strong>: <a href="https://myaccount.google.com/security" target="_blank" rel="noreferrer" className="inline-link">myaccount.google.com/security</a></li>
                <li>إنشاء <strong>App Password</strong> (Mail): <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="inline-link">myaccount.google.com/apppasswords</a> ثم نسخ الرمز (16 حرفًا) بدون مسافات.</li>
                <li>تفعيل <strong>IMAP</strong> في Gmail: الإعدادات → Forwarding and POP/IMAP → Enable IMAP.</li>
                <li>هنا: ضع App Password في حقل «كلمة مرور التطبيق» ثم <strong>حفظ</strong> ثم <strong>اختبار الاتصال</strong>.</li>
              </ol>
            </div>
            <div className="field">
              <label htmlFor="mb-pass">
                كلمة مرور التطبيق (App Password) — 16 حرفًا
                <a href={GMAIL_APP_PASSWORD_URL} target="_blank" rel="noreferrer" className="inline-link">
                  كيف أحصل عليها؟ <ExternalLink size={12} />
                </a>
              </label>
              <input id="mb-pass" dir="ltr" type="password" value={appPassword} onChange={(e) => setAppPassword(e.target.value)} placeholder="xxxx xxxx xxxx xxxx" autoComplete="new-password" />
              <p className="field-hint">تُحفظ كلمة المرور مشفّرة على الخادم المحلي ولا تُعاد إلى المتصفح أبدًا.</p>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="mb-limit">عدد الرسائل المجلوبة في كل فحص</label>
                <input id="mb-limit" dir="ltr" type="number" min={5} max={50} value={fetchLimit} onChange={(e) => setFetchLimit(Number(e.target.value) || 20)} />
              </div>
              <div className="field">
                <label htmlFor="mb-auto">دورية المزامنة التلقائية (بالدقائق، 0 لتعطيلها)</label>
                <input id="mb-auto" dir="ltr" type="number" min={0} max={60} value={autoSyncMin} onChange={(e) => setAutoSyncMin(Number(e.target.value) || 0)} />
              </div>
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={adding}>
                {adding ? <Loader2 size={16} className="spin" /> : <Plug size={16} />}
                {adding ? 'جارٍ الحفظ…' : 'حفظ العلبة'}
              </button>
            </div>
          </form>
        )}

        {mailboxes.length === 0 ? (
          <div className="empty-state">
            <Mail size={32} />
            <h3>لا توجد علبة Gmail مضافة</h3>
            <p>التطبيق يعمل حاليًا على بيانات تجريبية. أضف علبة Gmail لتشغيل المزامنة الحقيقية للوارد.</p>
          </div>
        ) : (
          <ul className="mailbox-list">
            {mailboxes.map((mb) => {
              const isEditing = editId === mb.id;
              return (
                <li key={mb.id} className="mailbox-item">
                  <div className="mailbox-main">
                    <span className="mailbox-avatar">
                      <Mail size={20} />
                    </span>
                    <div className="mailbox-info">
                      <div className="mailbox-title">
                        <strong>{mb.displayName || mb.email.split('@')[0]}</strong>
                        <span dir="ltr">{mb.email}</span>
                        {mb.verifiedAt ? (
                          <span className="tag tag-ok">
                            <ShieldCheck size={12} /> متحقَّق منها
                          </span>
                        ) : (
                          <span className="tag tag-warn">
                            <AlertTriangle size={12} /> لم تُختبر بعد
                          </span>
                        )}
                      </div>
                      <div className="mailbox-meta">
                        <span>آخر مزامنة: {mb.lastSyncAt ? formatRelative(mb.lastSyncAt) : 'لم تتم بعد'}</span>
                        <span>· {mb.fetchLimit} رسالة/فحص</span>
                        <span>· كل {mb.autoSyncMin} دقيقة</span>
                        {mb.lastSyncError && (
                          <span className="mailbox-error" title={mb.lastSyncError}>
                            <AlertTriangle size={12} /> {truncate(mb.lastSyncError, 80)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mailbox-actions">
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void test(mb)} disabled={Boolean(busy[mb.id])}>
                        {busy[mb.id] === 'test' ? <Loader2 size={15} className="spin" /> : <TestTube2 size={15} />}
                        اختبار
                      </button>
                      <button type="button" className="btn btn-soft btn-sm" onClick={() => void sync(mb)} disabled={Boolean(busy[mb.id])}>
                        {busy[mb.id] === 'sync' ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                        مزامنة
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title="تعديل الاسم أو كلمة المرور"
                        onClick={() => {
                          setEditId(isEditing ? null : mb.id);
                          setEditPassword('');
                          setEditName(mb.displayName || '');
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button type="button" className="icon-btn danger" title="حذف العلبة" onClick={() => void remove(mb)} disabled={Boolean(busy[mb.id])}>
                        {busy[mb.id] === 'delete' ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                      </button>
                    </div>
                  </div>
                  {isEditing && (
                    <div className="mailbox-edit">
                      <div className="field">
                        <label htmlFor={`mb-name-${mb.id}`}>الاسم المعروض</label>
                        <input id={`mb-name-${mb.id}`} value={editName} onChange={(e) => setEditName(e.target.value)} />
                      </div>
                      <div className="field">
                        <label htmlFor={`mb-pass-${mb.id}`}>كلمة مرور تطبيق جديدة (اتركها فارغة للإبقاء على الحالية)</label>
                        <input id={`mb-pass-${mb.id}`} dir="ltr" type="password" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder="•••• •••• •••• ••••" autoComplete="new-password" />
                      </div>
                      <div className="form-actions">
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveEdit(mb)} disabled={busy[mb.id] === 'save'}>
                          {busy[mb.id] === 'save' ? <Loader2 size={15} className="spin" /> : <Save size={15} />}
                          حفظ التعديلات
                        </button>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditId(null)}>
                          إلغاء
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

/* ========================================================================== */
/*                                  WhatsApp                                  */
/* ========================================================================== */

interface WaForm {
  enabled: boolean;
  phone: string;
  provider: string;
  windowDays: number;
  callmebotKey: string;
  ultramsgInstanceId: string;
  ultramsgToken: string;
  metaToken: string;
  metaPhoneNumberId: string;
  webhookUrl: string;
  webhookToken: string;
}

interface WhatsAppProps extends MailboxesProps {
  setNotifications: React.Dispatch<React.SetStateAction<NotificationItem[]>>;
  mergeNotifications: (list: NotificationItem[], announce?: boolean) => void;
}

function WhatsAppSection({ settings, setSettings, setNotifications, mergeNotifications, toast }: WhatsAppProps) {
  const wa = settings.whatsapp;
  const [form, setForm] = useState<WaForm>(() => ({
    enabled: wa.enabled,
    phone: wa.phone || '',
    provider: wa.provider || 'auto',
    windowDays: wa.windowDays ?? 2,
    callmebotKey: '',
    ultramsgInstanceId: wa.ultramsgInstanceId || '',
    ultramsgToken: '',
    metaToken: '',
    metaPhoneNumberId: wa.metaPhoneNumberId || '',
    webhookUrl: wa.webhookUrl || '',
    webhookToken: '',
  }));
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [linked, setLinked] = useState<WhatsAppLinkedStatus | null>(wa.linked ?? null);
  const [linkedBusy, setLinkedBusy] = useState(false);
  const { notifications } = useApp();

  const patch = (p: Partial<WaForm>) => setForm((f) => ({ ...f, ...p }));

  // While the "linked" channel is selected, keep the QR / connection state fresh.
  useEffect(() => {
    if (form.provider !== 'linked') return;
    let cancelled = false;
    const poll = async () => {
      try {
        const res = await api.linkedWhatsAppStatus();
        if (!cancelled) setLinked(res.linked);
      } catch {
        // ignore transient polling errors
      }
    };
    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 3000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [form.provider]);

  const startLink = async () => {
    setLinkedBusy(true);
    try {
      const res = await api.startLinkedWhatsApp();
      setLinked(res.linked);
      setSettings(res.settings);
      if (res.linked.connected) {
        toast('واتساب مرتبط ومتصل — سترسل الإشعارات تلقائيًا من رقمك.', 'success');
      } else if (res.linked.status === 'qr') {
        toast('امسح رمز QR الظاهر من واتساب هاتفك لإتمام الربط.', 'success');
      } else if (res.linked.error) {
        toast(res.linked.error, 'error');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر بدء ربط واتساب.', 'error');
    } finally {
      setLinkedBusy(false);
    }
  };

  const unlinkWhatsApp = async () => {
    setLinkedBusy(true);
    try {
      const res = await api.logoutLinkedWhatsApp();
      setLinked(res.linked);
      setSettings(res.settings);
      toast('تم فصل واتساب المرتبط.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر فصل واتساب المرتبط.', 'error');
    } finally {
      setLinkedBusy(false);
    }
  };

  // Refresh non-secret fields if settings changed elsewhere (e.g. after test or acceptance).
  useEffect(() => {
    setForm((f) => ({
      ...f,
      enabled: wa.enabled,
      phone: wa.phone || '',
      provider: wa.provider || 'auto',
      windowDays: wa.windowDays ?? 2,
      ultramsgInstanceId: wa.ultramsgInstanceId || '',
      metaPhoneNumberId: wa.metaPhoneNumberId || '',
      webhookUrl: wa.webhookUrl || '',
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wa.enabled, wa.phone, wa.provider, wa.windowDays, wa.ultramsgInstanceId, wa.metaPhoneNumberId, wa.webhookUrl]);

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        enabled: form.enabled,
        phone: form.phone.trim(),
        provider: form.provider,
        windowDays: form.windowDays,
        ultramsgInstanceId: form.ultramsgInstanceId.trim(),
        metaPhoneNumberId: form.metaPhoneNumberId.trim(),
        webhookUrl: form.webhookUrl.trim(),
      };
      if (form.callmebotKey.trim()) payload.callmebotApiKey = form.callmebotKey.trim();
      if (form.ultramsgToken.trim()) payload.ultramsgToken = form.ultramsgToken.trim();
      if (form.metaToken.trim()) payload.metaToken = form.metaToken.trim();
      if (form.webhookToken.trim()) payload.webhookToken = form.webhookToken.trim();
      // Do not sweep yet while the linked device is not connected; the scheduler
      // picks the mail up automatically as soon as WhatsApp is linked.
      if (form.provider === 'linked' && linked?.status !== 'connected') payload.runSweep = false;
      const res = await api.saveWhatsApp(payload);
      setSettings(res.settings);
      if (res.whatsapp?.linked) setLinked(res.whatsapp.linked);
      mergeNotifications(res.notifications || []);
      setForm((f) => ({ ...f, callmebotKey: '', ultramsgToken: '', metaToken: '', webhookToken: '' }));
      const sweep = res.sweep;
      if (sweep && sweep.processed?.length) {
        toast(`حُفظت الإعدادات، وعولج ${sweep.processed.length} تنبيه داخل نطاق المهلة.`, 'success');
      } else {
        toast('حُفظت إعدادات إشعارات واتساب.', 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حفظ إعدادات واتساب.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    setTesting(true);
    try {
      const res = await api.testWhatsApp(form.phone.trim() || undefined);
      setSettings(res.settings);
      mergeNotifications(res.notifications || []);
      toast(res.message || (res.ok ? 'أُرسلت رسالة الاختبار.' : 'تعذر إرسال رسالة الاختبار.'), res.ok ? 'success' : 'warning');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر إرسال رسالة الاختبار.', 'error');
    } finally {
      setTesting(false);
    }
  };

  const markAllRead = async () => {
    setShowLog(true);
    try {
      const res = await api.whatsappNotifications();
      mergeNotifications(res.notifications || []);
      setSettings(res.settings);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (showLog) void markAllRead();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeHint = WHATSAPP_PROVIDER_HINTS[form.provider] || '';

  return (
    <div className="settings-panel">
      <section className="card settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">تنبيهات فورية</span>
            <h2>إشعارات واتساب للبريد العاجل</h2>
            <p>
              يُرسل تنبيه تلقائي عند وصول أو تصنيف بريد <strong>عاجل</strong> تكون مهلته اليوم أو خلال اليومين المقبلين، مع منع التكرار.
            </p>
          </div>
          <label className={cn('switch', form.enabled && 'on')}>
            <input type="checkbox" checked={form.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
            <span className="switch-track">
              <span className="switch-thumb" />
            </span>
            <span>{form.enabled ? 'مفعّلة' : 'معطّلة'}</span>
          </label>
        </div>

        <div className="wa-status-strip">
          <span
            className={cn(
              'status-dot',
              wa.enabled
                ? wa.simulated || (wa.provider === 'linked' && linked?.status !== 'connected')
                  ? 'amber'
                  : 'green'
                : 'muted',
            )}
          />
          <span>
            {wa.enabled
              ? wa.simulated
                ? 'مفعّلة في وضع المحاكاة: تُسجَّل الإشعارات داخل التطبيق دون إرسال حقيقي (اضبط قناة إرسال).'
                : wa.provider === 'linked' && linked?.status !== 'connected'
                  ? 'القناة المختارة: WhatsApp المرتبط — لم يتم الربط بعد. اضغط «ربط واتساب» أدناه وامسح رمز QR.'
                  : `مفعّلة عبر: ${wa.activeChannelLabel}${wa.phone ? ` — ${wa.phone}` : ''}`
              : 'الإشعارات معطّلة حاليًا.'}
          </span>
        </div>

        <form onSubmit={save} className="wa-form">
          <div className="field-row">
            <div className="field">
              <label htmlFor="wa-phone">رقم واتساب المستقبل (بالصيغة الدولية)</label>
              <input id="wa-phone" dir="ltr" value={form.phone} onChange={(e) => patch({ phone: e.target.value })} placeholder="+212612345678" />
              <p className="field-hint">مثال: ‎+212612345678 — يُستقبل التنبيه على هذا الرقم.</p>
            </div>
            <div className="field">
              <label htmlFor="wa-window">نطاق المهلة المؤهِّلة للتنبيه</label>
              <select id="wa-window" value={form.windowDays} onChange={(e) => patch({ windowDays: Number(e.target.value) })}>
                {(wa.windowOptions || []).map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="wa-provider">قناة الإرسال</label>
            <select id="wa-provider" value={form.provider} onChange={(e) => patch({ provider: e.target.value })}>
              {(wa.providerIds || []).map((id) => (
                <option key={id} value={id}>
                  {WHATSAPP_PROVIDER_LABELS[id] || id}
                </option>
              ))}
            </select>
            {activeHint && <p className="field-hint">{activeHint}</p>}
          </div>

          {form.provider === 'callmebot' && (
            <div className="wa-channel-box">
              <div className="field">
                <label htmlFor="wa-callmebot">مفتاح CallMeBot API Key</label>
                <input id="wa-callmebot" dir="ltr" type="password" value={form.callmebotKey} onChange={(e) => patch({ callmebotKey: e.target.value })} placeholder={wa.hasCallmebotKey ? `${wa.callmebotKeyHint} — اتركه فارغًا للإبقاء` : 'أدخل المفتاح'} autoComplete="off" />
                <p className="field-hint">أرسل من هاتفك رسالة واتساب إلى ‎+34 644 51 95 23 نصها: I allow callmebot to send me messages — ستصلك بعدها API Key.</p>
              </div>
            </div>
          )}

          {form.provider === 'ultramsg' && (
            <div className="wa-channel-box">
              <div className="field-row">
                <div className="field">
                  <label htmlFor="wa-ultra-id">UltraMsg Instance ID</label>
                  <input id="wa-ultra-id" dir="ltr" value={form.ultramsgInstanceId} onChange={(e) => patch({ ultramsgInstanceId: e.target.value })} placeholder="instance12345" />
                </div>
                <div className="field">
                  <label htmlFor="wa-ultra-token">UltraMsg Token</label>
                  <input id="wa-ultra-token" dir="ltr" type="password" value={form.ultramsgToken} onChange={(e) => patch({ ultramsgToken: e.target.value })} placeholder={wa.hasUltramsgToken ? `${wa.ultramsgTokenHint} — اتركه فارغًا للإبقاء` : 'أدخل التوكن'} autoComplete="off" />
                </div>
              </div>
            </div>
          )}

          {form.provider === 'meta' && (
            <div className="wa-channel-box">
              <div className="field-row">
                <div className="field">
                  <label htmlFor="wa-meta-token">WhatsApp Cloud API Access Token</label>
                  <input id="wa-meta-token" dir="ltr" type="password" value={form.metaToken} onChange={(e) => patch({ metaToken: e.target.value })} placeholder={wa.hasMetaToken ? `${wa.metaTokenHint} — اتركه فارغًا للإبقاء` : 'أدخل التوكن الدائم'} autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor="wa-meta-phone">Phone Number ID</label>
                  <input id="wa-meta-phone" dir="ltr" value={form.metaPhoneNumberId} onChange={(e) => patch({ metaPhoneNumberId: e.target.value })} placeholder="123456789012345" />
                </div>
              </div>
              <p className="field-hint">الإرسال النصي الحر متاح خلال نافذة 24 ساعة من آخر رسالة للمستلم.</p>
            </div>
          )}

          {form.provider === 'linked' && (
            <div className="wa-channel-box wa-linked-box">
              {(!linked || linked.status === 'disconnected' || linked.status === 'error') && (
                <>
                  <p className="field-hint" style={{ margin: 0 }}>
                    حل مجاني وتلقائي 100%: اربط واتساب بحاسوبك مرة واحدة فقط — افتح واتساب على هاتفك ← الإعدادات (أو النقاط الثلاث ⋮) ← الأجهزة المرتبطة ← ربط جهاز، ثم امسح رمز QR الذي سيظهر هنا. بعدها تُرسل إشعارات البريد العاجل تلقائيًا من رقمك مباشرة دون أي خدمة خارجية.
                  </p>
                  {linked?.error && <p className="wa-linked-error">{linked.error}</p>}
                  <div className="wa-linked-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void startLink()} disabled={linkedBusy}>
                      {linkedBusy ? <Loader2 size={15} className="spin" /> : <QrCode size={15} />}
                      {linkedBusy ? 'جارٍ تجهيز رمز الربط…' : linked?.hasSavedSession ? 'إعادة الاتصال بواتساب' : 'ربط واتساب (إظهار رمز QR)'}
                    </button>
                  </div>
                </>
              )}

              {linked?.status === 'connecting' && (
                <p className="field-hint" style={{ margin: 0 }}>
                  <Loader2 size={14} className="spin" /> جارٍ الاتصال بواتساب وتجهيز رمز QR… إن لم يظهر الرمز خلال ثوانٍ فأعد المحاولة.
                </p>
              )}

              {linked?.status === 'qr' && linked.qrDataUrl && (
                <div className="wa-linked-qr">
                  <img src={linked.qrDataUrl} alt="رمز QR لربط واتساب" />
                  <div className="wa-linked-qr-info">
                    <strong>امسح الرمز من هاتفك لإتمام الربط</strong>
                    <ol className="wa-linked-steps">
                      <li>افتح واتساب على هاتفك.</li>
                      <li>الإعدادات (أو النقاط الثلاث ⋮) ← الأجهزة المرتبطة ← ربط جهاز.</li>
                      <li>وجّه الكاميرا إلى هذا الرمز وانتظر ظهور «تم الربط».</li>
                    </ol>
                    <p>الرمز يتجدد تلقائيًا عند انتهاء صلاحيته. أبقِ هذه الصفحة مفتوحة حتى تصبح الحالة «متصل».</p>
                  </div>
                </div>
              )}

              {linked?.status === 'connected' && (
                <div className="wa-linked-connected">
                  <CheckCircle2 size={16} />
                  <span>
                    واتساب المرتبط متصل
                    {linked.me?.name ? ` — ${linked.me.name}` : linked.me?.phone ? ` — +${linked.me.phone}` : ''}. ستُرسل
                    الإشعارات تلقائيًا من رقمك.
                  </span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void unlinkWhatsApp()} disabled={linkedBusy}>
                    {linkedBusy ? <Loader2 size={14} className="spin" /> : <Unplug size={14} />} فصل الربط
                  </button>
                </div>
              )}
            </div>
          )}

          {form.provider === 'webhook' && (
            <div className="wa-channel-box">
              <div className="field">
                <label htmlFor="wa-webhook">عنوان الـ Webhook (HTTPS)</label>
                <input id="wa-webhook" dir="ltr" value={form.webhookUrl} onChange={(e) => patch({ webhookUrl: e.target.value })} placeholder="https://example.com/webhook/whatsapp" />
              </div>
              <div className="field">
                <label htmlFor="wa-webhook-token">رمز التحقق (اختياري — Bearer Token)</label>
                <input id="wa-webhook-token" dir="ltr" type="password" value={form.webhookToken} onChange={(e) => patch({ webhookToken: e.target.value })} placeholder={wa.hasWebhookToken ? `${wa.webhookTokenHint} — اتركه فارغًا للإبقاء` : 'اختياري'} autoComplete="off" />
              </div>
            </div>
          )}

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
              {saving ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'}
            </button>
            <button type="button" className="btn btn-soft" onClick={() => void sendTest()} disabled={testing || !form.phone.trim()}>
              {testing ? <Loader2 size={16} className="spin" /> : <BellRing size={16} />}
              {testing ? 'جارٍ الإرسال…' : 'إرسال رسالة اختبار'}
            </button>
          </div>
        </form>
      </section>

      <section className="card settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">سجل التنبيهات</span>
            <h2>آخر إشعارات واتساب</h2>
            <p>سجل آخر الإشعارات المُرسلة أو المحاكاة أو الفاشلة.</p>
          </div>
          <span className="count-pill">{notifications.length}</span>
        </div>
        {notifications.length === 0 ? (
          <p className="muted">لم يُسجَّل أي إشعار بعد.</p>
        ) : (
          <ul className="notification-list">
            {notifications.slice(0, 8).map((n) => (
              <li key={n.id} className="notification-row">
                <span className={cn('notif-status', `notif-${n.status}`)}>
                  {n.status === 'sent' ? <CheckCircle2 size={15} /> : n.status === 'simulated' ? <Sparkles size={15} /> : <AlertTriangle size={15} />}
                </span>
                <div>
                  <strong>{n.emailSubject || 'رسالة اختبار'}</strong>
                  <p>{n.message}</p>
                  <span>
                    {n.to || '—'} · {formatDateTime(n.createdAt)}
                    {n.error ? ` · ${n.error}` : ''}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        <div className="form-actions">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setShowLog((v) => !v)}
          >
            <RefreshCw size={14} /> تحديث السجل
          </button>
        </div>
      </section>
    </div>
  );
}

/* ========================================================================== */
/*                                     AI                                     */
/* ========================================================================== */

function AiSection({ settings, setSettings, toast }: MailboxesProps) {
  const { providerCatalog } = useApp();
  const [selected, setSelected] = useState(settings.ai.activeProvider || 'local');
  const [edits, setEdits] = useState<Record<string, { model: string; baseUrl: string; apiKey: string }>>({});
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; message: string }>>({});

  const active = settings.ai.activeProvider || 'local';
  const providers = settings.ai.providers || {};

  useEffect(() => { setSelected((cur) => cur || active); }, [active]);
  useEffect(() => {
    const meta = metaOf(selected);
    if (!meta) return;
    setEdits((prev) => {
      const cur = prev[selected] || { model: '', baseUrl: '', apiKey: '' };
      const saved = providers[selected];
      const next = { ...cur };
      if (!next.baseUrl && !saved?.baseUrl) next.baseUrl = meta.defaultBaseUrl || '';
      if (!next.model && !saved?.model) next.model = meta.defaultModel || '';
      if (next.baseUrl === cur.baseUrl && next.model === cur.model) return prev;
      return { ...prev, [selected]: next };
    });
  }, [selected, providerCatalog]);

  const ids = useMemo(() => {
    const list = providerCatalog.map((p) => p.id);
    for (const id of Object.keys(providers)) if (!list.includes(id)) list.push(id);
    return list;
  }, [providerCatalog, providers]);

  const metaOf = (id: string) => providerCatalog.find((p) => p.id === id);
  const editFor = (id: string) => {
    const saved: AiProviderSettings | undefined = providers[id];
    const custom = edits[id];
    const meta = metaOf(id);
    return {
      model: custom?.model ?? saved?.model ?? meta?.defaultModel ?? '',
      baseUrl: custom?.baseUrl ?? saved?.baseUrl ?? meta?.defaultBaseUrl ?? '',
      apiKey: custom?.apiKey ?? '',
    };
  };
  const setEdit = (id: string, patch: Partial<{ model: string; baseUrl: string; apiKey: string }>) => {
    const cur = editFor(id);
    setEdits((prev) => ({ ...prev, [id]: { ...cur, ...patch } }));
  };
  const setBusyFor = (id: string, action: string | null) => setBusy((prev) => { const next = { ...prev }; if (action) next[id] = action; else delete next[id]; return next; });

  const activate = async (id: string) => {
    setBusyFor(id, 'activate');
    try { const res = await api.setActiveAi(id); setSettings(res.settings); toast(id === 'local' ? 'المحرك النشط الآن: التحليل المحلي.' : 'فُعّل المزوّد كمحرك نشط.', 'success'); }
    catch (err) { toast(err instanceof Error ? err.message : 'تعذر تفعيل المزوّد.', 'error'); }
    finally { setBusyFor(id, null); }
  };
  const saveProvider = async (id: string) => {
    const e = editFor(id); setBusyFor(id, 'save');
    try {
      const payload: { apiKey?: string; model?: string; baseUrl?: string } = {};
      if (e.apiKey.trim()) payload.apiKey = e.apiKey.trim();
      if (e.model.trim()) payload.model = e.model.trim();
      payload.baseUrl = e.baseUrl.trim();
      const res = await api.saveAiProvider(id, payload);
      setSettings(res.settings);
      setEdits((prev) => ({ ...prev, [id]: { ...editFor(id), apiKey: '' } }));
      toast(res.note || 'حُفظت إعدادات المزوّد.', 'success');
    } catch (err) { toast(err instanceof Error ? err.message : 'تعذر حفظ إعدادات المزوّد.', 'error'); }
    finally { setBusyFor(id, null); }
  };
  const clearKey = async (id: string) => {
    if (!window.confirm('هل تريد حذف مفتاح API المحفوظ لهذا المزوّد؟')) return;
    setBusyFor(id, 'save');
    try { const res = await api.saveAiProvider(id, { clearKey: true }); setSettings(res.settings); toast(res.note || 'حُذف المفتاح.', 'success'); }
    catch (err) { toast(err instanceof Error ? err.message : 'تعذر حذف المفتاح.', 'error'); }
    finally { setBusyFor(id, null); }
  };
  const testProviderFn = async (id: string) => {
    const e = editFor(id); setBusyFor(id, 'test');
    try {
      const res = await api.testAiProvider(id, { ...(e.apiKey.trim() ? { apiKey: e.apiKey.trim() } : {}), ...(e.model.trim() ? { model: e.model.trim() } : {}), ...(e.baseUrl.trim() ? { baseUrl: e.baseUrl.trim() } : {}) });
      setTestResults((prev) => ({ ...prev, [id]: { ok: res.ok, message: `${res.message}${res.latencyMs ? ` (${res.latencyMs}ms)` : ''}` } }));
      toast(res.ok ? `المزوّد يستجيب: ${res.message}` : res.message || 'فشل الاختبار.', res.ok ? 'success' : 'warning');
    } catch (err) { const message = err instanceof Error ? err.message : 'فشل اختبار المزوّد.'; setTestResults((prev) => ({ ...prev, [id]: { ok: false, message } })); toast(message, 'error'); }
    finally { setBusyFor(id, null); }
  };

  const meta = providerCatalog.find((p) => p.id === selected);
  const saved = providers[selected];
  const e = editFor(selected);
  const isLocal = selected === 'local' || meta?.kind === 'local' || !meta?.needsKey;
  const isActive = active === selected;
  const tr = testResults[selected];
  const modelGroups = providerCatalog.filter((p) => p.kind !== 'local' && (p.models || []).length > 0);

  return (
    <div className="settings-panel">
      <section className="card settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">محرك التحليل والصياغة</span>
            <h2>مزوّدو الذكاء الاصطناعي</h2>
            <p>اختر المولّد من القائمة المنسدلة، ثم اختر الموديل المناسب له. «التحليل المحلي» يعمل دون إنترنت ويُستخدم تلقائيًا كاحتياط.</p>
          </div>
          <span className="active-ai-pill"><Sparkles size={14} /> النشط: {active === 'local' ? 'التحليل المحلي' : providerCatalog.find((p) => p.id === active)?.name || active}</span>
        </div>

        <div className="provider-picker-row">
          <div className="field" style={{ flex: 1, minWidth: 220 }}>
            <label htmlFor="ai-provider-select">المولّد (المزوّد)</label>
            <select id="ai-provider-select" value={selected} onChange={(ev) => setSelected(ev.target.value)}>
              {ids.map((id) => {
                const m = providerCatalog.find((p) => p.id === id);
                return <option key={id} value={id}>{m?.name || id}{id === active ? ' (النشط)' : ''}</option>;
              })}
            </select>
          </div>
          <div className="field" style={{ alignSelf: 'end' }}>
            {!isActive ? (
              <button type="button" className="btn btn-primary" onClick={() => void activate(selected)} disabled={busy[selected] === 'activate' || (!isLocal && !saved?.hasKey)} title={!isLocal && !saved?.hasKey ? 'أضف مفتاح API أولًا' : ''}>
                {busy[selected] === 'activate' ? <Loader2 size={14} className="spin" /> : <Play size={14} />} تفعيل هذا المولّد
              </button>
            ) : (
              <span className="tag tag-ok" style={{ padding: '10px 14px' }}><CheckCircle2 size={12} /> المحرك النشط</span>
            )}
          </div>
        </div>

        {meta && (
          <div className={cn('provider-card', 'provider-card-single', isActive && 'active')}>
            <div className="provider-head">
              <div className="provider-title">
                <span className={cn('provider-icon', isActive && 'on')}>{isLocal ? <Sparkles size={18} /> : <Bot size={18} />}</span>
                <div>
                  <strong>{meta.name}{meta.free && <em className="free-pill">مجاني</em>}</strong>
                  <span>{meta.description}</span>
                </div>
              </div>
            </div>

            {!isLocal ? (
              <>
                <p className="provider-note">{meta.note}</p>
                <div className="provider-fields">
                  <div className="field">
                    <label htmlFor={`ai-key-${selected}`}><KeyRound size={13} /> مفتاح API {saved?.hasKey ? `(محفوظ: ${saved.keyHint || '••••'})` : ''}{meta.keyUrl && <a href={meta.keyUrl} target="_blank" rel="noreferrer" className="inline-link"> احصل على مفتاح <ExternalLink size={11} /></a>}</label>
                    <input id={`ai-key-${selected}`} dir="ltr" type="password" value={e.apiKey} onChange={(ev) => setEdit(selected, { apiKey: ev.target.value })} placeholder={saved?.hasKey ? 'اتركه فارغًا للإبقاء على المفتاح المحفوظ' : 'الصق مفتاح API هنا'} autoComplete="off" />
                  </div>
                  <div className="field">
                    <label htmlFor={`ai-model-${selected}`}>الموديل (لمولّد {meta.name})</label>
                    <select id={`ai-model-${selected}`} dir="ltr" value={e.model} onChange={(ev) => setEdit(selected, { model: ev.target.value })}>
                      <option value="">{meta.defaultModel ? `الافتراضي: ${meta.defaultModel}` : 'اختر موديلًا…'}</option>
                      {(meta.models || []).map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                    <input dir="ltr" value={e.model} onChange={(ev) => setEdit(selected, { model: ev.target.value })} placeholder={meta.defaultModel || 'أو اكتب اسم الموديل يدويًا'} style={{ marginTop: 8 }} />
                  </div>
                  <div className="field">
                    <label htmlFor={`ai-base-${selected}`}>عنوان الخدمة (Base URL)</label>
                    <input id={`ai-base-${selected}`} dir="ltr" value={e.baseUrl} onChange={(ev) => setEdit(selected, { baseUrl: ev.target.value })} placeholder={meta.defaultBaseUrl || 'العنوان الافتراضي'} />
                    <p className="field-hint">يُضبط تلقائيًا للمولّد المختار (يمكنك تغييره عند الحاجة).</p>
                  </div>
                </div>
                {tr && <p className={cn('provider-test-result', tr.ok ? 'ok' : 'fail')}>{tr.ok ? <Check size={14} /> : <AlertTriangle size={14} />} {tr.message}</p>}
                <div className="provider-actions">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveProvider(selected)} disabled={Boolean(busy[selected])}>{busy[selected] === 'save' ? <Loader2 size={14} className="spin" /> : <Save size={14} />} حفظ</button>
                  <button type="button" className="btn btn-soft btn-sm" onClick={() => void testProviderFn(selected)} disabled={Boolean(busy[selected])}>{busy[selected] === 'test' ? <Loader2 size={14} className="spin" /> : <TestTube2 size={14} />} اختبار الاتصال</button>
                  {saved?.hasKey && <button type="button" className="btn btn-ghost btn-sm btn-danger" onClick={() => void clearKey(selected)} disabled={Boolean(busy[selected])}><Trash2 size={14} /> حذف المفتاح</button>}
                </div>
              </>
            ) : (
              <p className="provider-note">تحليل فوري دون اتصال بالإنترنت: تصنيف الطلبات، استخراج المواعيد والمراجع، حساب الأولويات، وصياغة ردود أولية. لا يحتاج أي مفتاح.</p>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

/* ========================================================================== */
/*                                  Preferences                               */
/* -------------------------------------------------------------------------- */

function PreferencesSection({ settings, setSettings, toast }: MailboxesProps) {
  const p = settings.preferences;
  const [form, setForm] = useState({
    signature: p.signature || '',
    defaultTone: (p.defaultTone || 'formal') as any,
    autoAnalyze: p.autoAnalyze !== false,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm({
      signature: settings.preferences.signature || '',
      defaultTone: (settings.preferences.defaultTone || 'formal') as any,
      autoAnalyze: settings.preferences.autoAnalyze !== false,
    });
  }, [settings.preferences]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updatePreferences(form as any);
      setSettings(res.settings);
      toast('حُفظت التفضيلات.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حفظ التفضيلات.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="section-body">
      <div className="settings-block">
        <div className="block-head">
          <div>
            <span className="eyebrow">صياغة الردود</span>
            <h2>التفضيلات العامة</h2>
            <p>التوقيع والنبرة الافتراضية والتحليل التلقائي.</p>
          </div>
        </div>

        <form onSubmit={save} className="pref-form">
          <div className="field">
            <label htmlFor="pref-signature">التوقيع الثابت</label>
            <textarea id="pref-signature" rows={4} value={form.signature} onChange={(e) => setForm((f) => ({ ...f, signature: e.target.value }))} />
            <p className="field-hint">يُستعمل عند توليد الردود وفي القوالب (<code dir="ltr">{"{{signature}}"}</code>).</p>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="pref-tone">النبرة الافتراضية</label>
              <select id="pref-tone" value={form.defaultTone} onChange={(e) => setForm((f) => ({ ...f, defaultTone: e.target.value as any }))}>
                <option value="formal">رسمي متوازن</option>
                <option value="firm">حازم ومهني</option>
                <option value="concise">موجز ومباشر</option>
                <option value="cooperative">تعاوني</option>
              </select>
            </div>

            <label className="checkline" style={{ alignSelf: 'end', paddingBottom: 10 }}>
              <input type="checkbox" checked={form.autoAnalyze} onChange={(e) => setForm((f) => ({ ...f, autoAnalyze: e.target.checked }))} />
              <span>تحليل تلقائي بالذكاء الاصطناعي عند المزامنة (إن كان المزوّد مفعّلًا)</span>
            </label>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? <Loader2 className="spin" size={16} /> : <Save size={16} />}
              {saving ? 'جارٍ الحفظ…' : 'حفظ التفضيلات'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}


function AdminUsersSection({ settings, setSettings, toast, currentUser }: { settings: any; setSettings: any; toast: any; currentUser: any }) {
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingSupabase, setSavingSupabase] = useState(false);
  const [url, setUrl] = useState(settings.supabase?.url || '');
  const [anonKey, setAnonKey] = useState('');
  const [adminEmail, setAdminEmail] = useState(settings.supabase?.adminEmail || currentUser?.email || '');

  const load = async () => {
    setLoading(true);
    try { const res = await api.adminUsers(); setUsers(res.users || []); }
    catch (e: any) { toast(e?.message || 'تعذر جلب المستخدمين.', 'error'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const saveSupabase = async () => {
    setSavingSupabase(true);
    try {
      const res = await api.saveSupabaseSettings({ url, anonKey: anonKey || undefined, adminEmail });
      setSettings(res.settings);
      setAnonKey('');
      toast('تم حفظ إعدادات Supabase.', 'success');
    } catch (e: any) { toast(e?.message || 'تعذر الحفظ.', 'error'); }
    finally { setSavingSupabase(false); }
  };

  const act = async (id: string, kind: 'approve'|'reject'|'delete') => {
    try {
      if (kind === 'approve') await api.adminApproveUser(id);
      else if (kind === 'reject') await api.adminRejectUser(id);
      else await api.adminDeleteUser(id);
      await load();
      toast(kind === 'approve' ? 'تمت المصادقة على المستخدم.' : kind === 'reject' ? 'تم رفض المستخدم.' : 'تم حذف المستخدم.', 'success');
    } catch (e: any) { toast(e?.message || 'تعذرت العملية.', 'error'); }
  };

  return (
    <div className="card settings-section-card" style={{display:'grid', gap:16}}>
      <div className="card-head">
        <div>
          <h3 className="card-title"><Shield size={18} /> المستخدمون والمصادقة</h3>
          <p className="card-sub">أنت المسؤول. يمكنك مصادقة المستخدمين الجدد أو تعليقهم.</p>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>{loading ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />} تحديث</button>
      </div>

      <div style={{overflowX:'auto'}}>
        <table style={{width:'100%', borderCollapse:'collapse', fontSize:14}}>
          <thead><tr style={{textAlign:'right', borderBottom:'1px solid var(--line,#e5e7eb)'}}>
            <th style={{padding:'8px'}}>الاسم</th><th>البريد</th><th>واتساب</th><th>الحالة</th><th>إجراء</th>
          </tr></thead>
          <tbody>
            {users.length === 0 && <tr><td colSpan={5} style={{padding:12,color:'#6b7280'}}>لا يوجد مستخدمون بعد.</td></tr>}
            {users.map((u) => (
              <tr key={u.id} style={{borderBottom:'1px solid #f0f0f0'}}>
                <td style={{padding:'8px'}}>{u.name || '—'} {u.isAdmin && <span className="tag" style={{marginInlineStart:6}}>مسؤول</span>}</td>
                <td dir="ltr" style={{textAlign:'right'}}>{u.email}</td>
                <td dir="ltr" style={{textAlign:'right'}}>{u.phone || '—'}</td>
                <td>{u.status === 'approved' ? 'مصادق' : u.status === 'rejected' ? 'مرفوض' : 'بانتظار المصادقة'}</td>
                <td style={{display:'flex',gap:6,padding:'6px 0'}}>
                  {u.status !== 'approved' && <button type="button" className="btn btn-primary btn-sm" onClick={() => void act(u.id,'approve')}><UserCheck size={14} /> مصادقة</button>}
                  {u.status !== 'rejected' && !u.isAdmin && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act(u.id,'reject')}><UserX size={14} /> رفض</button>}
                  {!u.isAdmin && <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act(u.id,'delete')}><Trash2 size={14} /> حذف</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{borderTop:'1px solid var(--line,#e5e7eb)', paddingTop:16}}>
        <h4 style={{margin:'0 0 8px'}}><Shield size={16} /> ربط Supabase (للمصادقة المركزية)</h4>
        <p className="card-sub" style={{marginBottom:10}}>اختياري: عند ضبطه، تُسجَّل الحسابات وتتم المصادقة مركزياً عبر Supabase. اتركه فارغاً للعمل المحلي فقط.</p>
        <div className="field"><label>Supabase URL</label><input dir="ltr" value={url} onChange={(e)=>setUrl(e.target.value)} placeholder="https://xxxx.supabase.co" /></div>
        <div className="field" style={{marginTop:8}}><label>Supabase Anon Key</label><input dir="ltr" type="password" value={anonKey} onChange={(e)=>setAnonKey(e.target.value)} placeholder={settings.supabase?.hasAnonKey ? 'مفتاح محفوظ (اتركه فارغاً للإبقاء عليه)' : 'anon key'} /></div>
        <div className="field" style={{marginTop:8}}><label>بريد المسؤول (للموافقة التلقائية)</label><input dir="ltr" value={adminEmail} onChange={(e)=>setAdminEmail(e.target.value)} placeholder="admin@example.com" /></div>
        <div style={{marginTop:10, display:'flex', gap:8, alignItems:'center'}}>
          <button type="button" className="btn btn-primary" onClick={() => void saveSupabase()} disabled={savingSupabase}>{savingSupabase ? <Loader2 size={15} className="spin" /> : <Save size={15} />} حفظ إعدادات Supabase</button>
          <span style={{fontSize:12,color:'#6b7280'}}>{settings.supabase?.enabled ? 'مفعّل' : 'غير مفعّل (وضع محلي)'}</span>
        </div>
      </div>
    </div>
  );
}
