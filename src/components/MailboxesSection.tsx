import { useEffect, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Link2,
  Loader2,
  Mail,
  MailPlus,
  Pencil,
  Plug,
  RefreshCw,
  Save,
  ShieldCheck,
  TestTube2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useApp } from '../AppContext';
import type { MailboxSettings, Settings } from '../types';
import { cn, formatDateTime, formatRelative, truncate } from '../utils';

const GOOGLE_CLOUD_CREDENTIALS_URL = 'https://console.cloud.google.com/apis/credentials';
const GOOGLE_CLOUD_CONSENT_URL = 'https://console.cloud.google.com/apis/credentials/consent';
const GOOGLE_CLOUD_BRANDING_URL = 'https://console.cloud.google.com/auth/branding';
const GOOGLE_SEARCH_CONSOLE_URL = 'https://search.google.com/search-console/welcome';
const PUBLIC_HOME_URL = 'https://ahbibi-root.github.io/boitemail/';
const PUBLIC_PRIVACY_URL = 'https://ahbibi-root.github.io/boitemail/privacy.html';
const PUBLIC_TERMS_URL = 'https://ahbibi-root.github.io/boitemail/terms.html';
const PUBLIC_AUTH_DOMAIN = 'ahbibi-root.github.io';

interface MailboxesProps {
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings | null>>;
  toast: (text: string, kind?: 'success' | 'error' | 'info' | 'warning') => void;
}

export function MailboxesSection({ settings, setSettings, toast }: MailboxesProps) {
  const { setEmails } = useApp();
  const mailboxes = settings.mailboxes;
  const googleOAuth =
    settings.googleOAuth || {
      clientId: '',
      hasClientSecret: false,
      redirectUri: `${window.location.origin}/api/oauth/google/callback`,
      configured: false,
    };

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [appPassword, setAppPassword] = useState('');
  const [fetchLimit, setFetchLimit] = useState(20);
  const [autoSyncMin, setAutoSyncMin] = useState(2);
  const [authMode, setAuthMode] = useState<'appPassword' | 'oauth'>('appPassword');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [editId, setEditId] = useState<string | null>(null);
  const [editPassword, setEditPassword] = useState('');
  const [editName, setEditName] = useState('');
  const [showAdd, setShowAdd] = useState(false);

  const [clientIdInput, setClientIdInput] = useState(googleOAuth.clientId || '');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [savingOAuthConfig, setSavingOAuthConfig] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [oauthStarting, setOauthStarting] = useState<string | null>(null);
  const [showAdvancedOAuth, setShowAdvancedOAuth] = useState(false);
  const [importingConfig, setImportingConfig] = useState(false);
  const [oauthFlow, setOauthFlow] = useState<{
    state: string;
    purpose: 'add' | 'reconnect';
    mailboxId?: string;
    url: string;
  } | null>(null);

  useEffect(() => {
    setClientIdInput(googleOAuth.clientId || '');
  }, [googleOAuth.clientId]);

  useEffect(() => {
    if (!oauthFlow) return;
    let cancelled = false;
    let timer: number | undefined;
    let attempts = 0;
    let failures = 0;
    const flow = oauthFlow;

    const poll = async () => {
      try {
        const res = await api.googleOAuthStatus(flow.state);
        if (cancelled) return;
        failures = 0;
        if (res.status === 'success') {
          if (res.settings) setSettings(res.settings);
          setOauthFlow(null);
          if (flow.purpose === 'add') {
            setShowAdd(false);
            setEmail('');
            setDisplayName('');
            setAppPassword('');
            setAuthMode('appPassword');
            toast('تم ربط علبة Gmail عبر Google. اختبر الاتصال ثم شغّل المزامنة.', 'success');
          } else {
            toast('تم تجديد ربط علبة Gmail عبر Google. اختبر الاتصال ثم شغّل المزامنة.', 'success');
          }
          return;
        }
        if (res.status === 'error' || res.status === 'expired') {
          setOauthFlow(null);
          toast(
            res.error ||
              (res.status === 'expired'
                ? 'انتهت صلاحية طلب الربط عبر Google. ابدأ من جديد.'
                : 'تعذر ربط Google.'),
            'error',
          );
          return;
        }
      } catch (err) {
        if (cancelled) return;
        failures += 1;
        if (failures >= 4) {
          setOauthFlow(null);
          toast(err instanceof Error ? err.message : 'تعذر متابعة حالة الربط عبر Google.', 'error');
          return;
        }
      }
      attempts += 1;
      if (attempts >= 240) {
        setOauthFlow(null);
        toast('انتهت مهلة انتظار تسجيل الدخول عبر Google. يمكنك إغلاق نافذة المتصفح والمحاولة مجددًا.', 'warning');
        return;
      }
      timer = window.setTimeout(poll, 1500);
    };

    timer = window.setTimeout(poll, 1500);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [oauthFlow, setSettings, toast]);

  const setBusyFor = (id: string, action: string | null) =>
    setBusy((prev) => {
      const next = { ...prev };
      if (action) next[id] = action;
      else delete next[id];
      return next;
    });

  const saveGoogleOAuthConfig = async (e: FormEvent) => {
    e.preventDefault();
    const id = clientIdInput.trim();
    if (!id) return toast('أدخل Google OAuth Client ID.', 'warning');
    if (!/\.apps\.googleusercontent\.com$/i.test(id)) {
      return toast('Google OAuth Client ID يجب أن ينتهي بـ .apps.googleusercontent.com.', 'warning');
    }
    setSavingOAuthConfig(true);
    try {
      const res = await api.saveGoogleOAuth({
        clientId: id,
        ...(clientSecretInput.trim() ? { clientSecret: clientSecretInput.trim() } : {}),
      });
      setSettings(res.settings);
      setClientSecretInput('');
      toast('حُفظت إعدادات Google OAuth. يمكنك الآن ربط علب Gmail عبر Google.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حفظ إعدادات Google OAuth.', 'error');
    } finally {
      setSavingOAuthConfig(false);
    }
  };

  const importOAuthConfigFile = async (file: File) => {
    setImportingConfig(true);
    try {
      const text = await file.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new Error('ملف الإعدادات غير صالح (JSON).');
      }
      const obj = (parsed && typeof parsed === 'object') ? (parsed as Record<string, unknown>) : {};
      const cfg = (obj.config && typeof obj.config === 'object') ? (obj.config as Record<string, unknown>) : obj;
      const clientId = String(cfg.clientId || cfg.client_id || '').trim();
      const clientSecret = String(cfg.clientSecret || cfg.client_secret || '').trim();
      if (!clientId || !clientSecret) {
        throw new Error('ملف الإعدادات لا يحتوي على Client ID و Client Secret.');
      }
      const res = await api.saveGoogleOAuth({ clientId, clientSecret });
      setSettings(res.settings);
      setClientIdInput(clientId);
      setClientSecretInput('');
      setShowAdvancedOAuth(false);
      toast('تم استيراد إعدادات الربط بنجاح. يمكنك الآن ربط علبة Gmail.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر استيراد ملف إعدادات الربط.', 'error');
    } finally {
      setImportingConfig(false);
    }
  };

  const copyText = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      toast(`تم النسخ: ${label}`, 'success');
      window.setTimeout(() => setCopiedKey((v) => (v === key ? null : v)), 2200);
    } catch {
      toast('تعذر النسخ التلقائي. انسخ القيمة يدويًا.', 'warning');
    }
  };

  const startOAuth = async (
    purpose: 'add' | 'reconnect',
    payload: { email?: string; mailboxId?: string; displayName?: string; fetchLimit?: number; autoSyncMin?: number },
    busyKey: string,
  ) => {
    if (oauthFlow) {
      toast('هناك عملية ربط عبر Google جارية بالفعل. أكملها أو ألغِها أولًا.', 'warning');
      return;
    }
    setOauthStarting(busyKey);
    try {
      const res = await api.startGoogleOAuth({ purpose, ...payload });
      setOauthFlow({ state: res.state, purpose, mailboxId: payload.mailboxId, url: res.url });
      window.open(res.url, '_blank', 'noopener,noreferrer');
      toast('فُتح المتصفح لتسجيل الدخول إلى Google. أكمل الموافقة ثم عد إلى التطبيق.', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر بدء الربط عبر Google.', 'error');
    } finally {
      setOauthStarting(null);
    }
  };

  const cancelOAuth = () => {
    if (!oauthFlow) return;
    const state = oauthFlow.state;
    setOauthFlow(null);
    toast('أُلغيت متابعة الربط عبر Google.', 'info');
    api.cancelGoogleOAuth(state).catch(() => {});
  };

  const submitAdd = async (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return toast('أدخل عنوان Gmail.', 'warning');
    if (authMode === 'oauth') {
      await startOAuth(
        'add',
        { email: email.trim(), displayName: displayName.trim(), fetchLimit, autoSyncMin },
        'add',
      );
      return;
    }
    if (!appPassword.trim()) return toast('أدخل كلمة مرور التطبيق (App Password).', 'warning');
    setAdding(true);
    try {
      const res = await api.createMailbox({
        email: email.trim(),
        appPassword: appPassword.trim(),
        displayName: displayName.trim(),
        fetchLimit,
        autoSyncMin,
      });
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

  const linkGoogle = async (mb: MailboxSettings) => {
    if (mb.authType !== 'oauth') {
      const ok = window.confirm(
        `سيؤدي الربط عبر Google إلى استبدال كلمة مرور التطبيق للعلبة ${mb.email} بتسجيل الدخول عبر Google. هل تريد المتابعة؟`,
      );
      if (!ok) return;
    }
    await startOAuth('reconnect', { mailboxId: mb.id }, mb.id);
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
      <section className="card settings-card oauth-config-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">Gmail OAuth 2.0</span>
            <h2>إعداد الربط عبر Google (بدون كلمة مرور تطبيق)</h2>
            <p>
              أضف OAuth Client من Google Cloud مرة واحدة، ثم اربط علب Gmail عبر زر «تسجيل الدخول عبر Google» دون
              تفعيل التحقق بخطوتين ودون إنشاء كلمة مرور تطبيق.
            </p>
          </div>
          <span className={cn('tag', googleOAuth.configured ? 'tag-ok' : 'tag-warn')}>
            {googleOAuth.configured ? (
              <>
                <CheckCircle2 size={12} /> مهيأ
              </>
            ) : (
              <>
                <AlertTriangle size={12} /> غير مهيأ
              </>
            )}
          </span>
        </div>

        <div className="oauth-import-card">
          <div className="oauth-import-main">
            <div>
              <strong>للمستخدمين:</strong> إذا أرسل لك المؤسّس ملف إعدادات الربط، استورده هنا ثم اربط علبة Gmail مباشرة.
            </div>
            <div className="oauth-import-actions">
              <label className={cn('btn btn-primary', importingConfig && 'is-loading')}>
                {importingConfig ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
                {importingConfig ? 'جارٍ الاستيراد…' : 'استيراد ملف إعدادات الربط'}
                <input
                  type="file"
                  accept=".json,application/json"
                  style={{ display: 'none' }}
                  disabled={importingConfig}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.currentTarget.value = '';
                    if (f) void importOAuthConfigFile(f);
                  }}
                />
              </label>
              <button type="button" className="btn btn-ghost" onClick={() => setShowAdvancedOAuth((v) => !v)}>
                {showAdvancedOAuth ? 'إخفاء الإعداد اليدوي' : 'إعداد يدوي (للمؤسّس)'}
              </button>
            </div>
          </div>
          <p className="field-hint" style={{ margin: 0 }}>
            ملف الإعدادات يخص هذا التطبيق فقط. لا تشاركه إلا مع جهة موثوقة.
          </p>
        </div>

        {showAdvancedOAuth && (
        <form className="oauth-config-form" onSubmit={saveGoogleOAuthConfig}>
          <div className="field-row">
            <div className="field">
              <label htmlFor="goauth-client-id">Google OAuth Client ID</label>
              <input
                id="goauth-client-id"
                dir="ltr"
                value={clientIdInput}
                onChange={(e) => setClientIdInput(e.target.value)}
                placeholder="xxxxx.apps.googleusercontent.com"
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label htmlFor="goauth-client-secret">
                Google OAuth Client Secret {googleOAuth.hasClientSecret ? '(محفوظ محليًا)' : ''}
              </label>
              <input
                id="goauth-client-secret"
                dir="ltr"
                type="password"
                value={clientSecretInput}
                onChange={(e) => setClientSecretInput(e.target.value)}
                placeholder={
                  googleOAuth.hasClientSecret ? '•••••••••• (اتركه فارغًا للإبقاء على الحالي)' : 'GOCSPX-...'
                }
                autoComplete="new-password"
              />
              <p className="field-hint">
                يُحفظ في config.json المحلي ولا يُعاد عرضه في الواجهة. عند تغيير Client ID يُمسح السر القديم تلقائيًا.
              </p>
            </div>
          </div>

          <div className="field">
            <label>Redirect URI (لعميل Web application أو إذا طلبه Google)</label>
            <div className="oauth-redirect-row">
              <code dir="ltr">{googleOAuth.redirectUri}</code>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => void copyText('redirect', googleOAuth.redirectUri, 'Redirect URI')}
              >
                {copiedKey === 'redirect' ? <Check size={14} /> : <Copy size={14} />}
                {copiedKey === 'redirect' ? 'نُسخ' : 'نسخ'}
              </button>
            </div>
            <p className="field-hint">
              اختر <strong>Desktop app</strong> عند إنشاء OAuth Client ID ليعمل الربط المحلي دون تسجيل هذا العنوان؛
              وإن اخترت <strong>Web application</strong> فأضف العنوان أعلاه في Authorized redirect URIs.
            </p>
          </div>

          <div className="field">
            <label>روابط Google Auth Platform / Branding (انسخها كما هي)</label>
            <div className="oauth-links-card">
              <div className="oauth-link-row">
                <span className="oauth-link-label">Application home page</span>
                <code dir="ltr">{PUBLIC_HOME_URL}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText('home', PUBLIC_HOME_URL, 'رابط الصفحة الرئيسية')}>
                  {copiedKey === 'home' ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKey === 'home' ? 'نُسخ' : 'نسخ'}
                </button>
              </div>
              <div className="oauth-link-row">
                <span className="oauth-link-label">Privacy policy link</span>
                <code dir="ltr">{PUBLIC_PRIVACY_URL}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText('privacy', PUBLIC_PRIVACY_URL, 'رابط سياسة الخصوصية')}>
                  {copiedKey === 'privacy' ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKey === 'privacy' ? 'نُسخ' : 'نسخ'}
                </button>
              </div>
              <div className="oauth-link-row">
                <span className="oauth-link-label">Terms of service link</span>
                <code dir="ltr">{PUBLIC_TERMS_URL}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText('terms', PUBLIC_TERMS_URL, 'رابط شروط الاستخدام')}>
                  {copiedKey === 'terms' ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKey === 'terms' ? 'نُسخ' : 'نسخ'}
                </button>
              </div>
              <div className="oauth-link-row">
                <span className="oauth-link-label">Authorized domain</span>
                <code dir="ltr">{PUBLIC_AUTH_DOMAIN}</code>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyText('domain', PUBLIC_AUTH_DOMAIN, 'النطاق المصرّح به')}>
                  {copiedKey === 'domain' ? <Check size={14} /> : <Copy size={14} />}
                  {copiedKey === 'domain' ? 'نُسخ' : 'نسخ'}
                </button>
              </div>
            </div>
            <p className="field-hint">
              ضع هذه الروابط في{' '}
              <a href={GOOGLE_CLOUD_BRANDING_URL} target="_blank" rel="noreferrer" className="inline-link">
                Google Auth Platform → Branding <ExternalLink size={11} />
              </a>
              . النطاق يُضاف في خانة <strong>Authorized domains</strong> بدون <code dir="ltr">https://</code>.
            </p>
          </div>

          <div className="notice">
            <strong>إعداد Google Cloud مرة واحدة (خطوات مفصلة):</strong>
            <ol style={{ margin: '8px 0 0', paddingInlineStart: 18, lineHeight: 1.9 }}>
              <li>
                افتح{' '}
                <a href={GOOGLE_CLOUD_CREDENTIALS_URL} target="_blank" rel="noreferrer" className="inline-link">
                  Google Cloud Console → APIs &amp; Services → Credentials <ExternalLink size={11} />
                </a>{' '}
                وسجّل الدخول بنفس حساب Google الذي تريد ربطه (أو حساب مدير).
              </li>
              <li>من أعلى الصفحة أنشئ مشروعًا جديدًا (Create project) أو اختر مشروعًا موجودًا.</li>
              <li>
                من{' '}
                <a href={GOOGLE_CLOUD_BRANDING_URL} target="_blank" rel="noreferrer" className="inline-link">
                  Google Auth Platform → Branding <ExternalLink size={11} />
                </a>
                : أكمل اسم التطبيق وبريد الدعم/المطور، ثم الصق روابط <strong>الصفحة الرئيسية / الخصوصية / الشروط</strong> و<strong>النطاق</strong> من المربع أعلاه.
                <div style={{ marginTop: 4, color: 'var(--ink-soft)' }}>
                  إذا ظهر خطأ «الموقع غير مسجّل باسمك»: أثبت الملكية في{' '}
                  <a href={GOOGLE_SEARCH_CONSOLE_URL} target="_blank" rel="noreferrer" className="inline-link">
                    Google Search Console <ExternalLink size={11} />
                  </a>{' '}
                  (أضف خاصية <strong>URL prefix</strong> للرابط <code dir="ltr">{PUBLIC_HOME_URL}</code> ثم تحقّق بملف HTML أو وسم meta)، وبعد نجاح التحقق ارجع واضغط حفظ.
                </div>
              </li>
              <li>
                من{' '}
                <a href={GOOGLE_CLOUD_CONSENT_URL} target="_blank" rel="noreferrer" className="inline-link">
                  Audience / OAuth consent screen <ExternalLink size={11} />
                </a>
                : اختر <strong>External</strong>. أثناء الاختبار أضف Gmail في <strong>Test users</strong>.
                ثم اضغط <strong>Publish app → Confirm</strong> لتصبح الحالة <strong>In production</strong> (هذا يمنع انتهاء الربط بعد 7 أيام).
              </li>
              <li>
                من <strong>Data Access</strong> أضف النطاقات: <code dir="ltr">openid</code>، <code dir="ltr">email</code>، <code dir="ltr">https://mail.google.com/</code>.
              </li>
              <li>
                ارجع إلى <strong>Credentials / Clients</strong> ثم اضغط <strong>Create Credentials → OAuth client ID</strong>.
                اختر <strong>Desktop app</strong> (الأسهل). إذا اخترت <strong>Web application</strong> فأضف Redirect URI:
                <div style={{ marginTop: 6 }}><code dir="ltr">{googleOAuth.redirectUri}</code></div>
              </li>
              <li>انسخ <strong>Client ID</strong> و<strong>Client Secret</strong> والصقهما أعلاه ثم اضغط <strong>حفظ إعدادات Google OAuth</strong>.</li>
              <li>أسفل الصفحة اضغط <strong>إضافة علبة Gmail</strong>، اختر <strong>تسجيل الدخول عبر Google (OAuth)</strong>، ثم أكمل الموافقة في المتصفح.</li>
            </ol>
            <p style={{ margin: '8px 0 0', lineHeight: 1.8 }}>
              <strong>مهم:</strong> بعد النشر (Production) أعد ربط العلبة مرة واحدة. لا حاجة لـ Google Verification للاستخدام الشخصي؛ يكفي Publish app. يتم حفظ البيانات محليًا فقط.
            </p>
          </div>

          <div className="form-actions">
            <button type="submit" className="btn btn-soft" disabled={savingOAuthConfig}>
              {savingOAuthConfig ? <Loader2 size={16} className="spin" /> : <Save size={16} />}
              {savingOAuthConfig ? 'جارٍ الحفظ…' : 'حفظ إعدادات Google OAuth'}
            </button>
            {googleOAuth.hasClientSecret && (
              <span className="oauth-secret-state">
                <ShieldCheck size={14} /> Client Secret محفوظ محليًا
              </span>
            )}
          </div>
        </form>
        )}
      </section>

      <section className="card settings-card">
        <div className="settings-card-head">
          <div>
            <span className="eyebrow">المزامنة مع Gmail</span>
            <h2>علب البريد المتصلة</h2>
            <p>تُقرأ الرسائل غير المقروءة والجديدة من INBOX فقط، ويُرسل الرد من نفس العلبة بعد تأكيدك النهائي.</p>
            <p className="field-hint" style={{ marginTop: 8 }}>
              <strong>مهم:</strong> عمليات التطبيق لا تؤثر على بريد Gmail الأصلي — المزامنة قراءة فقط، وتعليم مقروء/غير مقروء
              أو الحذف داخل التطبيق يتم محليًا فقط ولا يغيّر رسائل Gmail الأصلية. (الإرسال فقط هو ما يرسل رسالة جديدة عبر Gmail
              عندما تضغط إرسال.)
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? <X size={16} /> : <MailPlus size={16} />}
            {showAdd ? 'إلغاء' : 'إضافة علبة Gmail'}
          </button>
        </div>

        {oauthFlow && (
          <div className="oauth-pending" role="status">
            <div className="oauth-pending-main">
              <Loader2 size={16} className="spin" />
              <span>
                {oauthFlow.purpose === 'add'
                  ? 'في انتظار إكمال ربط العلبة الجديدة عبر Google...'
                  : 'في انتظار إكمال إعادة الربط عبر Google...'}{' '}
                أكمل الموافقة في المتصفح.
              </span>
            </div>
            <div className="oauth-pending-actions">
              <a href={oauthFlow.url} target="_blank" rel="noreferrer" className="inline-link">
                إعادة فتح صفحة Google
              </a>
              <button type="button" className="btn btn-ghost btn-sm" onClick={cancelOAuth}>
                <X size={14} /> إلغاء
              </button>
            </div>
          </div>
        )}

        {showAdd && (
          <form className="mailbox-form" onSubmit={submitAdd}>
            <div className="auth-mode-switch" role="tablist" aria-label="طريقة الربط بـ Gmail">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'appPassword'}
                className={cn('auth-mode-btn', authMode === 'appPassword' && 'active')}
                onClick={() => setAuthMode('appPassword')}
              >
                <KeyRound size={14} /> كلمة مرور التطبيق
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'oauth'}
                className={cn('auth-mode-btn', authMode === 'oauth' && 'active')}
                onClick={() => setAuthMode('oauth')}
              >
                <Link2 size={14} /> تسجيل الدخول عبر Google (OAuth)
              </button>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="mb-email">عنوان Gmail</label>
                <input
                  id="mb-email"
                  dir="ltr"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="cabinet@gmail.com"
                  autoComplete="off"
                />
              </div>
              <div className="field">
                <label htmlFor="mb-name">الاسم المعروض (اختياري)</label>
                <input
                  id="mb-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="المكتب — فرع الدار البيضاء"
                />
              </div>
            </div>

            {authMode === 'appPassword' ? (
              <>
                <div className="notice" style={{ marginBottom: 0 }}>
                  <strong>ما يلزم فعله (على حساب Gmail):</strong>
                  <ol style={{ margin: '8px 0 0', paddingInlineStart: 18, lineHeight: 1.9 }}>
                    <li>
                      تفعيل <strong>التحقق بخطوتين</strong>:{' '}
                      <a href="https://myaccount.google.com/security" target="_blank" rel="noreferrer" className="inline-link">
                        myaccount.google.com/security
                      </a>
                    </li>
                    <li>
                      إنشاء <strong>App Password</strong> (Mail):{' '}
                      <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="inline-link">
                        myaccount.google.com/apppasswords
                      </a>{' '}
                      ثم نسخ الرمز (16 حرفًا) بدون مسافات.
                    </li>
                    <li>تفعيل <strong>IMAP</strong> في Gmail: الإعدادات → Forwarding and POP/IMAP → Enable IMAP.</li>
                    <li>
                      هنا: ضع App Password في حقل «كلمة مرور التطبيق» ثم <strong>حفظ</strong> ثم <strong>اختبار الاتصال</strong>.
                    </li>
                  </ol>
                </div>
                <div className="field">
                  <label htmlFor="mb-pass">
                    كلمة مرور التطبيق (App Password) — 16 حرفًا
                    <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="inline-link">
                      كيف أحصل عليها؟ <ExternalLink size={12} />
                    </a>
                  </label>
                  <input
                    id="mb-pass"
                    dir="ltr"
                    type="password"
                    value={appPassword}
                    onChange={(e) => setAppPassword(e.target.value)}
                    placeholder="xxxx xxxx xxxx xxxx"
                    autoComplete="new-password"
                  />
                  <p className="field-hint">تُحفظ كلمة المرور على الخادم المحلي فقط ولا تُعاد إلى المتصفح أبدًا.</p>
                </div>
              </>
            ) : (
              <div className="notice" style={{ marginBottom: 0 }}>
                <strong>الربط عبر Google OAuth 2.0 (بدون كلمة مرور تطبيق وبدون تفعيل التحقق بخطوتين):</strong>
                <ol style={{ margin: '8px 0 0', paddingInlineStart: 18, lineHeight: 1.9 }}>
                  <li>
                    تأكد من حفظ <strong>Google OAuth Client ID</strong> في بطاقة «إعداد الربط عبر Google» أعلاه.
                  </li>
                  <li>
                    اضغط زر <strong>تسجيل الدخول عبر Google</strong> بالأسفل؛ سيُفتح المتصفح تلقائيًا.
                  </li>
                  <li>اختر حساب Gmail المطابق للعنوان أعلاه ووافق على قراءة البريد وإرساله.</li>
                  <li>
                    بعد ظهور رسالة النجاح، عُد إلى التطبيق؛ ستُضاف العلبة تلقائيًا. اضغط <strong>اختبار</strong> ثم{' '}
                    <strong>مزامنة</strong>.
                  </li>
                </ol>
                {!googleOAuth.configured && (
                  <p style={{ margin: '8px 0 0', fontWeight: 600 }}>
                    لم تُضبط إعدادات Google OAuth بعد؛ احفظ Client ID في الأعلى أولًا.
                  </p>
                )}
              </div>
            )}

            <div className="field-row">
              <div className="field">
                <label htmlFor="mb-limit">عدد الرسائل المجلوبة في كل فحص</label>
                <input
                  id="mb-limit"
                  dir="ltr"
                  type="number"
                  min={5}
                  max={50}
                  value={fetchLimit}
                  onChange={(e) => setFetchLimit(Number(e.target.value) || 20)}
                />
              </div>
              <div className="field">
                <label htmlFor="mb-auto">دورية المزامنة التلقائية (بالدقائق، 0 لتعطيلها)</label>
                <input
                  id="mb-auto"
                  dir="ltr"
                  type="number"
                  min={0}
                  max={60}
                  value={autoSyncMin}
                  onChange={(e) => setAutoSyncMin(Number(e.target.value) || 0)}
                />
              </div>
            </div>
            <div className="form-actions">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={adding || oauthStarting === 'add' || Boolean(oauthFlow)}
              >
                {authMode === 'oauth' ? (
                  oauthStarting === 'add' ? (
                    <Loader2 size={16} className="spin" />
                  ) : (
                    <Link2 size={16} />
                  )
                ) : adding ? (
                  <Loader2 size={16} className="spin" />
                ) : (
                  <Plug size={16} />
                )}
                {authMode === 'oauth'
                  ? oauthStarting === 'add'
                    ? 'جارٍ فتح Google…'
                    : 'تسجيل الدخول عبر Google'
                  : adding
                    ? 'جارٍ الحفظ…'
                    : 'حفظ العلبة'}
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
              const isOAuth = mb.authType === 'oauth';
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
                        <span className={cn('tag', isOAuth ? 'tag-oauth' : 'tag-company')}>
                          {isOAuth ? <Link2 size={12} /> : <KeyRound size={12} />}
                          {isOAuth ? 'Google OAuth' : 'App Password'}
                        </span>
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
                        {isOAuth && mb.oauthConnectedAt && (
                          <span>· OAuth منذ {formatRelative(mb.oauthConnectedAt)}</span>
                        )}
                        {isOAuth && !mb.hasOAuth && (
                          <span className="mailbox-error">
                            <AlertTriangle size={12} /> الربط عبر Google غير مكتمل
                          </span>
                        )}
                        {mb.lastSyncError && (
                          <span className="mailbox-error" title={mb.lastSyncError}>
                            <AlertTriangle size={12} /> {truncate(mb.lastSyncError, 80)}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="mailbox-actions">
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void test(mb)}
                        disabled={Boolean(busy[mb.id])}
                      >
                        {busy[mb.id] === 'test' ? <Loader2 size={15} className="spin" /> : <TestTube2 size={15} />}
                        اختبار
                      </button>
                      <button
                        type="button"
                        className="btn btn-soft btn-sm"
                        onClick={() => void sync(mb)}
                        disabled={Boolean(busy[mb.id])}
                      >
                        {busy[mb.id] === 'sync' ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                        مزامنة
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title={isOAuth ? 'إعادة الربط عبر Google' : 'الربط عبر Google OAuth'}
                        onClick={() => void linkGoogle(mb)}
                        disabled={Boolean(busy[mb.id]) || Boolean(oauthFlow) || oauthStarting === mb.id}
                      >
                        {oauthStarting === mb.id ? <Loader2 size={15} className="spin" /> : <Link2 size={15} />}
                      </button>
                      <button
                        type="button"
                        className="icon-btn"
                        title={isOAuth ? 'تعديل الاسم المعروض' : 'تعديل الاسم أو كلمة المرور'}
                        onClick={() => {
                          setEditId(isEditing ? null : mb.id);
                          setEditPassword('');
                          setEditName(mb.displayName || '');
                        }}
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger"
                        title="حذف العلبة"
                        onClick={() => void remove(mb)}
                        disabled={Boolean(busy[mb.id])}
                      >
                        {busy[mb.id] === 'delete' ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                      </button>
                    </div>
                  </div>
                  {isEditing && (
                    <div className="mailbox-edit">
                      <div className="field">
                        <label htmlFor={`mb-name-${mb.id}`}>الاسم المعروض</label>
                        <input
                          id={`mb-name-${mb.id}`}
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                        />
                      </div>
                      {isOAuth ? (
                        <div className="oauth-link-note">
                          هذه العلبة مرتبطة عبر <strong>Google OAuth 2.0</strong>
                          {mb.oauthConnectedAt ? ` (آخر ربط: ${formatDateTime(mb.oauthConnectedAt)})` : ''}. لتجديد الربط
                          استخدم زر <Link2 size={12} /> في شريط الإجراءات. إدخال كلمة مرور تطبيق غير متاح لهذه العلبة.
                        </div>
                      ) : (
                        <div className="field">
                          <label htmlFor={`mb-pass-${mb.id}`}>كلمة مرور تطبيق جديدة (اتركها فارغة للإبقاء على الحالية)</label>
                          <input
                            id={`mb-pass-${mb.id}`}
                            dir="ltr"
                            type="password"
                            value={editPassword}
                            onChange={(e) => setEditPassword(e.target.value)}
                            placeholder="•••• •••• •••• ••••"
                            autoComplete="new-password"
                          />
                        </div>
                      )}
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void saveEdit(mb)}
                          disabled={busy[mb.id] === 'save'}
                        >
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
