import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpLeft, Building2, Check, Clock, Mail, MailOpen, Plus, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../AppContext';
import { cn, formatRelative, initials, normalizeArabic, truncate } from '../utils';
import { CATEGORY_LABELS, CATEGORY_ORDER, PRIORITY_LABELS } from '../constants';

const TONES = ['navy', 'gold', 'green', 'wine', 'teal', 'slate'];

type SenderRow = { id: string; email: string; name: string; company: string; notes?: string; createdAt?: string };
type Suggestion = { email: string; name: string; company: string; lastSeen?: string; sampleSubject?: string; count?: number };

export function SendersPage() {
  const { emails, toast } = useApp();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [senders, setSenders] = useState<SenderRow[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.listSenders();
      setSenders((res.senders || []) as SenderRow[]);
      setSuggestions((res.suggestions || []) as Suggestion[]);
    } catch (e: any) {
      toast(e?.message || 'تعذر تحميل سجل المرسلين.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const register = async (s: Suggestion) => {
    try {
      await api.saveSender({ email: s.email, name: s.name || '', company: s.company || '' });
      toast('تم حفظ المرسل في السجل.', 'success');
      await load();
    } catch (e: any) { toast(e?.message || 'تعذر حفظ المرسل.', 'error'); }
  };

  const remove = async (id: string) => {
    if (!window.confirm('حذف هذا المرسل من السجل؟')) return;
    try { await api.deleteSender(id); setSenders((list) => list.filter((x) => x.id !== id)); await load(); }
    catch (e: any) { toast(e?.message || 'تعذر الحذف.', 'error'); }
  };

  const groups = useMemo(() => {
    const map = new Map<string, { company: string; emails: typeof emails; contacts: Map<string, { name: string; email: string; role?: string; count: number }>; unread: number; urgent: number; awaitingReply: number; lastDate: string; }>();
    for (const e of emails) {
      const company = (e.company || 'غير محدد').trim();
      let g = map.get(company);
      if (!g) { g = { company, emails: [], contacts: new Map(), unread: 0, urgent: 0, awaitingReply: 0, lastDate: e.date }; map.set(company, g); }
      g.emails.push(e);
      if (!e.isRead) g.unread += 1;
      if ((e.priority === 'urgent' || e.priority === 'high') && !e.isReplied) g.urgent += 1;
      if (!e.isReplied) g.awaitingReply += 1;
      if (new Date(e.date).getTime() > new Date(g.lastDate).getTime()) g.lastDate = e.date;
      const emailKey = (e.from?.email || e.from?.name || e.id).toLowerCase();
      const c = g.contacts.get(emailKey);
      if (c) c.count += 1;
      else g.contacts.set(emailKey, { name: e.from?.name || e.from?.email || 'غير معروف', email: e.from?.email || '', role: (e.from as any)?.role, count: 1 });
    }
    return [...map.values()].sort((a, b) => new Date(b.lastDate).getTime() - new Date(a.lastDate).getTime());
  }, [emails]);

  const filtered = useMemo(() => {
    const q = normalizeArabic(search.trim());
    if (!q) return groups;
    return groups.filter((g) => {
      const hay = normalizeArabic([g.company, ...[...g.contacts.values()].flatMap((c) => [c.name, c.email, c.role || '']), ...g.emails.map((e) => e.subject)].join(' '));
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
          <span className="eyebrow">دليل جهات المراسلة والمرسلين</span>
          <h1>المرسلون</h1>
          <p className="page-sub">{totalCompanies} جهة • {awaiting} رسالة بانتظار الرد • {totalUnread} غير مقروءة</p>
        </div>
        <div className="head-actions">
          <div className="search-box search-box-sm">
            <Search size={16} />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث عن جهة أو مرسل" />
          </div>
        </div>
      </header>

      <div className="card" style={{padding:16, marginBottom:16}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',marginBottom:12}}>
          <div>
            <h3 style={{margin:0,display:'flex',alignItems:'center',gap:8}}><Users size={18} /> سجل المرسلين</h3>
            <p className="page-sub" style={{margin:'4px 0 0'}}>المرسلون المسجلون يتم تذكّرهم هنا. يمكنك حذف أي مرسل.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>{loading ? '...' : 'تحديث'}</button>
        </div>

        {suggestions.length > 0 && (
          <div style={{marginBottom:14}}>
            <div style={{fontSize:13,fontWeight:700,marginBottom:8,color:'#7a5b12'}}>مرسلون جدد مقترحون (غير مسجلين)</div>
            <div style={{display:'grid',gap:8}}>
              {suggestions.slice(0,8).map((s) => (
                <div key={s.email} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px',border:'1px solid #eadfbf',background:'#fffaf0',borderRadius:10,flexWrap:'wrap'}}>
                  <span className="contact-avatar">{initials(s.name || s.email)}</span>
                  <div style={{minWidth:0,flex:1}}>
                    <div style={{fontWeight:600}}>{s.name || s.email}</div>
                    <div style={{fontSize:12,color:'#6b7280'}} dir="ltr">{s.email}</div>
                    <div style={{fontSize:12,color:'#6b7280'}}>{s.company || 'جهة غير محددة'}{s.count ? ` • ${s.count} رسالة` : ''}</div>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => void register(s)}><UserPlus size={14} /> تسجيل</button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div style={{fontSize:13,fontWeight:700,marginBottom:8}}>المسجلون ({senders.length})</div>
          {senders.length === 0 ? (
            <div style={{fontSize:13,color:'#6b7280',padding:'8px 0'}}>لا يوجد مرسلون مسجلون بعد. سجّل من الاقتراحات أعلاه.</div>
          ) : (
            <div style={{display:'grid',gap:8}}>
              {senders.map((s) => (
                <div key={s.id} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px',border:'1px solid var(--line,#e5e7eb)',borderRadius:10,flexWrap:'wrap'}}>
                  <span className="contact-avatar">{initials(s.name || s.email)}</span>
                  <div style={{minWidth:0,flex:1}}>
                    <div style={{fontWeight:600}}>{s.name || s.email} <span className="tag" style={{marginInlineStart:6}}><Check size={11} /> مسجل</span></div>
                    <div style={{fontSize:12,color:'#6b7280'}} dir="ltr">{s.email}</div>
                    <div style={{fontSize:12,color:'#6b7280'}}>{s.company || '—'}</div>
                  </div>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove(s.id)}><Trash2 size={14} /> حذف</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state card">
          <Users size={32} />
          <h3>لا توجد مراسلات مطابقة</h3>
          <p>جرّب تعديل البحث أو ألغِ الفلتر لعرض جميع المرسلين.</p>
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
                    {initials(g.company.replace(/^(شركة|مؤسسة)\s+/, ''))}
                  </span>
                  <div className="sender-head-text">
                    <h2>{g.company}</h2>
                    <p><Building2 size={13} /> {g.emails.length} رسالة • آخر مراسلة {formatRelative(g.lastDate)}</p>
                  </div>
                </div>
                <div className="sender-stats">
                  <div><span>غير مقروءة</span><strong>{g.unread}</strong></div>
                  <div><span>بانتظار الرد</span><strong>{g.awaitingReply}</strong></div>
                  <div><span>عاجل / مهم</span><strong>{g.urgent}</strong></div>
                  <div><span>المرسلون</span><strong>{g.contacts.size}</strong></div>
                </div>
                {categoryCounts.length > 0 && (
                  <div className="sender-cats">
                    {categoryCounts.map(({ c, n }) => (
                      <span key={c} className={`tag tag-cat-${c}`}>{CATEGORY_LABELS[c]} • {n}</span>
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
                            <span>{e.from?.name} • {formatRelative(e.date)}</span>
                          </div>
                          <span className={`tag tag-pri-${e.priority}`}>{PRIORITY_LABELS[e.priority]}</span>
                          {e.isReplied ? <MailOpen size={15} /> : <Mail size={15} />}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="sender-foot">
                  <Link to={`/?q=${encodeURIComponent(g.company)}`} className="link-more">عرض رسائل هذه الجهة في الوارد <ArrowUpLeft size={15} /></Link>
                  <span className="muted small"><Clock size={12} /> {formatRelative(g.lastDate)}</span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
