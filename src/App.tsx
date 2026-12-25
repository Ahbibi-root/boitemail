import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert, X } from 'lucide-react';
import { api } from './api';
import { AppContext, type AppContextValue, type ToastKind } from './AppContext';
import type {
  ArchiveItem,
  BootstrapData,
  Email,
  MetaInfo,
  NotificationItem,
  ProviderCatalogItem,
  Settings,
  SweepSummary,
  SyncStatus,
  Template,
} from './types';
import { PRIORITY_LABELS } from './constants';
import { LoginPage } from './components/LoginPage';
import { Layout } from './components/Layout';
import { InboxPage } from './components/InboxPage';
import { SendersPage } from './components/SendersPage';
import { TemplatesPage } from './components/TemplatesPage';
import { ArchivePage } from './components/ArchivePage';
import { SettingsPage } from './components/SettingsPage';

interface ToastItem {
  id: number;
  text: string;
  kind: ToastKind;
}

function mergeNotificationLists(incoming: NotificationItem[], current: NotificationItem[]): NotificationItem[] {
  const map = new Map<string, NotificationItem>();
  for (const item of current) map.set(item.id, item);
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 80);
}

export function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .me()
      .then(() => alive && setAuthed(true))
      .catch(() => alive && setAuthed(false));
    const onUnauthorized = () => setAuthed(false);
    window.addEventListener('mizan:unauthorized', onUnauthorized);
    return () => {
      alive = false;
      window.removeEventListener('mizan:unauthorized', onUnauthorized);
    };
  }, []);

  if (authed === null) {
    return (
      <div className="splash-screen">
        <img src="/petit-bureau.png" alt="شعار لوحة قيادة البريد الإلكتروني" className="splash-logo" />
        <Loader2 className="spin" size={22} />
        <span>جارٍ التحقق من الجلسة…</span>
      </div>
    );
  }

  if (!authed) {
    return <LoginPage onSuccess={() => setAuthed(true)} />;
  }

  return <AuthedApp onLogout={() => setAuthed(false)} />;
}

function AuthedApp({ onLogout }: { onLogout: () => void }) {
  const [emails, setEmails] = useState<Email[]>([]);
  const [templates, setTemplates] = useState<Template[]>([]);
  const [archive, setArchive] = useState<ArchiveItem[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [providerCatalog, setProviderCatalog] = useState<ProviderCatalogItem[]>([]);
  const [sync, setSync] = useState<SyncStatus | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [meta, setMeta] = useState<MetaInfo | null>(null);
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [ready, setReady] = useState(false);
  const toastIdRef = useRef(1);
  const settingsRef = useRef<Settings | null>(null);
  const emailsRef = useRef<Email[]>([]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    emailsRef.current = emails;
  }, [emails]);
  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (text: string, kind: ToastKind = 'info') => {
      if (!text) return;
      const id = toastIdRef.current++;
      setToasts((prev) => [...prev.slice(-3), { id, text, kind }]);
      window.setTimeout(() => dismissToast(id), kind === 'error' ? 7000 : 4500);
    },
    [dismissToast],
  );

  const applyBootstrap = useCallback((data: BootstrapData) => {
    setEmails(data.emails);
    setTemplates(data.templates);
    setArchive(data.archive);
    setSettings(data.settings);
    setProviderCatalog(data.providerCatalog);
    setSync(data.sync);
    setNotifications(data.notifications || []);
    setMeta(data.meta);
  }, []);

  const refresh = useCallback(
    async (opts: { silent?: boolean } = {}) => {
      try {
        const data = await api.bootstrap();
        applyBootstrap(data);
        setReady(true);
        return data;
      } catch (err) {
        if (!opts.silent) {
          toast(err instanceof Error ? err.message : 'تعذر تحديث البيانات من الخادم المحلي.', 'error');
        }
        return null;
      }
    },
    [applyBootstrap, toast],
  );

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const mergeNotifications = useCallback((list: NotificationItem[], announce = false) => {
    if (!Array.isArray(list) || list.length === 0) return;
    setNotifications((prev) => {
      const before = new Set(prev.map((n) => n.id));
      if (announce) {
        const fresh = list.filter((n) => !before.has(n.id) && n.status !== 'simulated' && n.trigger !== 'test');
        if (fresh.length === 1) {
          toast(`إشعار واتساب: ${fresh[0].message}`, 'success');
        }
      }
      return mergeNotificationLists(list, prev);
    });
  }, [toast]);

  const handleSweep = useCallback(
    (sweep?: SweepSummary | null, opts: { silent?: boolean } = {}) => {
      if (!sweep || sweep.skipped || !Array.isArray(sweep.processed) || sweep.processed.length === 0) return;
      void api
        .whatsappNotifications()
        .then((res) => {
          mergeNotifications(res.notifications);
          setSettings(res.settings);
        })
        .catch(() => undefined);
      if (opts.silent) return;
      const sent = sweep.processed.filter((p) => p.status === 'sent').length;
      const simulated = sweep.processed.filter((p) => p.status === 'simulated').length;
      const failed = sweep.processed.filter((p) => p.status === 'failed');
      if (sent > 0) toast(`تم إرسال ${sent} إشعار واتساب للبريد العاجل.`, 'success');
      if (simulated > 0) toast(`سُجّل ${simulated} إشعار واتساب في وضع المحاكاة (اضبط قناة الإرسال من الإعدادات).`, 'info');
      if (failed.length > 0) toast(failed[0].error || 'تعذر إرسال أحد إشعارات واتساب.', 'error');
    },
    [mergeNotifications, toast],
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    onLogout();
  }, [onLogout]);

  /* --------------------------- Background polling ------------------------- */

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void refresh({ silent: true });
    }, 12_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const contextValue = useMemo<AppContextValue | null>(() => {
    if (!settings || !sync || !meta) return null;
    return {
      emails,
      templates,
      archive,
      settings,
      providerCatalog,
      sync,
      notifications,
      meta,
      currentUser,
      setEmails,
      setTemplates,
      setArchive,
      setSettings,
      setSync,
      setNotifications,
      refresh,
      mergeNotifications,
      handleSweep,
      toast,
      logout,
    };
  }, [
    emails,
    templates,
    archive,
    settings,
    providerCatalog,
    sync,
    notifications,
    meta,
    refresh,
    mergeNotifications,
    handleSweep,
    toast,
    logout,
  ]);

  if (!ready || !contextValue) {
    return (
      <div className="splash-screen">
        <img src="/petit-bureau.png" alt="شعار لوحة قيادة البريد الإلكتروني" className="splash-logo" />
        <Loader2 className="spin" size={22} />
        <span>جارٍ تحميل مساحة العمل…</span>
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`}>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <AppContext.Provider value={contextValue}>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route path="/" element={<InboxPage />} />
            <Route path="/senders" element={<SendersPage />} />
            <Route path="/templates" element={<TemplatesPage />} />
            <Route path="/archive" element={<ArchivePage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <div className="toast-stack" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.kind}`} role="status">
            {t.kind === 'success' ? (
              <CheckCircle2 size={18} />
            ) : t.kind === 'error' ? (
              <AlertCircle size={18} />
            ) : t.kind === 'warning' ? (
              <TriangleAlert size={18} />
            ) : (
              <Info size={18} />
            )}
            <span>{t.text}</span>
            <button type="button" className="toast-close" onClick={() => dismissToast(t.id)} aria-label="إغلاق">
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
