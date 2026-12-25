import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpLeft, Building2, Clock, Mail, MailOpen, Search, Users } from 'lucide-react';
import { useApp } from '../AppContext';
import { cn, formatRelative, initials, normalizeArabic, truncate } from '../utils';
import { CATEGORY_LABELS, CATEGORY_ORDER, PRIORITY_LABELS } from '../constants';

const TONES = ['navy', 'gold', 'green', 'wine', 'teal', 'slate'];

export function SendersPage() {
  const { emails } = useApp();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const groups = useMemo(() => {
    const map = new Map<
      string,
      {
        company: string;
        emails: typeof emails;
        contacts: Map<string, { name: string; email: string; role?: string; count: number }>;
        unread: number;
        urgent: number;
        awaitingReply: number;
        lastDate: string;
      }
    >();
    for (const e of emails) {
      const company = (e.company || 'جهة غير محددة').trim();
      let g = map.get(company);
      if (!g) {
        g = { company, emails: [], contacts: new Map(), unread: 0, urgent: 0, awaitingReply: 0, lastDate: e.date };
        map.set(company, g);
      }
      g.emails.push(e);
      if (!e.isRead) g.unread += 1;
      if ((e.priority === 'urgent' || e.priority === 'high') && !e.isReplied) g.urgent += 1;
      if (!e.isReplied) g.awaitingReply += 1;
      if (new Date(e.date).getTime() > new Date(g.lastDate).getTime()) g.lastDate = e.date;
      const emailKey = (e.from?.email || e.from?.name || e.id).toLowerCase();
      const c = g.contacts.get(emailKey);
      if (c) c.count += 1;
      else g.contacts.set(emailKey, { name: e.from?.name || e.from?.email || 'غير معروف', email: e.from?.email || '', role: e.from?.role, count: 1 });
    }
    return [...map.values()].sort((a, b) => new Date(b.lastDate).getTime() - new Date(a.lastDate).getTime());
  }, [emails]);

  const filtered = useMemo(() => {
    const q = normalizeArabic(search.trim());
    if (!q) return groups;
    return groups.filter((g) => {
      const hay = normalizeArabic(
        [g.company, ...[...g.contacts.values()].flatMap((c) => [c.name, c.email, c.role || '']), ...g.emails.map((e) => e.subject)].join(' '),
      );
      return hay.includes(q);
    });
  }, [groups, search]);

  const totalCompanies = groups.length;
  const totalUnread = emails.filter((e) => !e.isRead).length;
  const awaiting = emails.filter((e) => !e.isReplied).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">دليل شركات التأمين والمراسلين</span>
          <h1>المراسلون</h1>
          <p className="page-sub">
            {totalCompanies} جهة · {awaiting} رسالة بانتظار الرد · {totalUnread} غير مقروءة — مرتّبون حسب آخر مراسلة
          </p>
        </div>
        <div className="head-actions">
          <div className="search-box search-box-sm">
            <Search size={16} />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث عن شركة أو مراسل…" />
          </div>
        </div>
      </header>

      {filtered.length === 0 ? (
        <div className="empty-state card">
          <Users size={32} />
          <h3>لا يوجد مراسلون مطابقون</h3>
          <p>عدّل عبارة البحث أو أضف علبة بريد لمزامنة الوارد.</p>
        </div>
      ) : (
        <div className="senders-grid">
          {filtered.map((g, idx) => {
            const isOpen = Boolean(expanded[g.company]);
            const categoryCounts = CATEGORY_ORDER.map((c) => ({ c, n: g.emails.filter((e) => e.category === c).length })).filter((x) => x.n > 0);
            return (
              <article key={g.company} className="sender-card">
                <div className="sender-card-head">
                  <span className={cn('avatar avatar-lg', `sender-tone-${TONES[idx % TONES.length]}`)}>
                    {initials(g.company.replace(/^(شركة|مجموعة)\s+/, ''))}
                  </span>
                  <div className="sender-head-text">
                    <h2>{g.company}</h2>
                    <p>
                      <Building2 size={13} /> {g.emails.length} رسالة · آخر مراسلة {formatRelative(g.lastDate)}
                    </p>
                  </div>
                </div>

                <div className="sender-stats">
                  <div>
                    <span>غير مقروءة</span>
                    <strong>{g.unread}</strong>
                  </div>
                  <div>
                    <span>بانتظار الرد</span>
                    <strong>{g.awaitingReply}</strong>
                  </div>
                  <div>
                    <span>عاجل / مرتفع</span>
                    <strong>{g.urgent}</strong>
                  </div>
                  <div>
                    <span>المراسلون</span>
                    <strong>{g.contacts.size}</strong>
                  </div>
                </div>

                {categoryCounts.length > 0 && (
                  <div className="sender-cats">
                    {categoryCounts.map(({ c, n }) => (
                      <span key={c} className={`tag tag-cat-${c}`}>
                        {CATEGORY_LABELS[c]} · {n}
                      </span>
                    ))}
                  </div>
                )}

                <div className="sender-contacts">
                  {[...g.contacts.values()].map((c) => (
                    <div key={c.email || c.name} className="contact-chip">
                      <span className="contact-avatar">{initials(c.name)}</span>
                      <div>
                        <strong>{c.name}</strong>
                        <span dir="ltr">{c.email}</span>
                        {c.role && <em>{c.role}</em>}
                      </div>
                      <i>{c.count}</i>
                    </div>
                  ))}
                </div>

                <button type="button" className="btn btn-ghost btn-sm sender-toggle" onClick={() => setExpanded((p) => ({ ...p, [g.company]: !p[g.company] }))}>
                  {isOpen ? 'إخفاء الرسائل' : `عرض الرسائل (${g.emails.length})`}
                </button>

                {isOpen && (
                  <ul className="sender-mails">
                    {g.emails.map((e) => (
                      <li key={e.id}>
                        <Link to={`/?q=${encodeURIComponent(g.company)}`} className="sender-mail-link">
                          <span className={cn('dot', e.isRead ? 'read' : 'unread')} />
                          <div>
                            <strong>{truncate(e.subject, 70)}</strong>
                            <span>
                              {e.from?.name} · {formatRelative(e.date)}
                            </span>
                          </div>
                          <span className={`tag tag-pri-${e.priority}`}>{PRIORITY_LABELS[e.priority]}</span>
                          {e.isReplied ? <MailOpen size={15} /> : <Mail size={15} />}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}

                <div className="sender-foot">
                  <Link to={`/?q=${encodeURIComponent(g.company)}`} className="link-more">
                    عرض رسائل هذه الجهة في الوارد <ArrowUpLeft size={15} />
                  </Link>
                  <span className="muted small">
                    <Clock size={12} /> {formatRelative(g.lastDate)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
