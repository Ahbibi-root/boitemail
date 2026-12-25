import { NavLink, Outlet } from 'react-router-dom';
import {
  Archive,
  Building2,
  FileText,
  Inbox,
  Loader2,
  LogOut,
  Mail,
  Settings as SettingsIcon,
  Sparkles,
} from 'lucide-react';
import { useApp } from '../AppContext';
import { cn } from '../utils';

const NAV_ITEMS = [
  { to: '/', label: 'الوارد', icon: Inbox, end: true },
  { to: '/senders', label: 'المراسلون', icon: Building2, end: false },
  { to: '/templates', label: 'القوالب', icon: FileText, end: false },
  { to: '/archive', label: 'الأرشيف', icon: Archive, end: false },
  { to: '/settings', label: 'الإعدادات', icon: SettingsIcon, end: false },
];

export function Layout() {
  const { emails, settings, sync, logout } = useApp();
  const unread = emails.filter((e) => !e.isRead).length;
  const wa = settings.whatsapp;
  const provider = settings.ai.activeProvider || 'local';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/petit-bureau.png" alt="شعار لوحة قيادة البريد الإلكتروني" className="brand-avatar" />
          <div className="brand-text">
            <div className="brand-ar">
              <span>لوحة قيادة البريد الإلكتروني</span>
            </div>
            <div className="brand-fr playfair">Gestion Boîte Mail</div>
            <div className="brand-tag">إدارة البريد القانوني</div>
          </div>
        </div>

        <nav className="side-nav" aria-label="التنقل الرئيسي">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={({ isActive }) => cn('nav-link', isActive && 'active')}>
              <Icon size={19} />
              <span>{label}</span>
              {to === '/' && unread > 0 && <em className="nav-badge">{unread}</em>}
              {to === '/settings' && wa.enabled && <i className={cn('nav-dot', wa.simulated ? 'sim' : 'on')} title="إشعارات واتساب مفعّلة" />}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-card">
          <div className="side-card-row">
            <Mail size={16} />
            <div>
              <strong>مزامنة Gmail</strong>
              <span>{sync.running ? 'جارٍ تحديث الوارد…' : (settings.mailboxes?.length ? `${settings.mailboxes.length} علبة مربوطة` : 'لا توجد علبة مربوطة')}</span>
            </div>
          </div>
          <div className="side-card-row">
            <Sparkles size={16} />
            <div>
              <strong>محرك التحليل</strong>
              <span>{provider === 'local' ? 'التحليل المحلي (بدون إنترنت)' : provider}</span>
            </div>
          </div>
          <div className="side-card-row">
            <span className={cn('status-dot', wa.enabled ? (wa.simulated ? 'amber' : 'green') : 'muted')} />
            <div>
              <strong>إشعارات واتساب</strong>
              <span>{wa.enabled ? `${wa.activeChannelLabel || 'مفعّلة'}${wa.phone ? ` — ${wa.phone}` : ''}` : 'غير مفعّلة'}</span>
            </div>
          </div>
        </div>

        <div className="sidebar-foot">
          <div className="sync-mini">
            <span className={cn('status-dot', sync.running ? 'amber pulse' : 'green')} />
            <span>{sync.running ? 'جارٍ تحديث الوارد…' : 'الخادم المحلي متصل'}</span>
          </div>
          <button type="button" className="logout-btn" onClick={() => void logout()}>
            <LogOut size={17} />
            <span>تسجيل الخروج</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <Outlet />
      </main>
    </div>
  );
}
