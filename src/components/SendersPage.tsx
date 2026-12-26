import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowUpLeft, Building2, Check, ChevronDown, Clock, Mail, MailOpen, Pencil, Phone, Plus,
  Search, Trash2, UserPlus, Users, X,
} from 'lucide-react';
import { api } from '../api';
import { useApp } from '../AppContext';
import { cn, formatRelative, initials, normalizeArabic, truncate } from '../utils';
import { CATEGORY_LABELS, CATEGORY_ORDER, PRIORITY_LABELS } from '../constants';

const TONES = ['navy', 'gold', 'green', 'wine', 'teal', 'slate'];
const NO_COMPANY = 'بدون شركة تأمين';

type SenderRow = {
  id: string;
  email: string;
  name: string;
  phone?: string;
  company: string;
  department?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
};
type Suggestion = { email: string; name: string; company: string; lastSeen?: string; sampleSubject?: string; count?: number };
type SenderForm = { id: string | null; email: string; name: string; phone: string; company: string; department: string };

export function SendersPage() {
  const { emails, toast } = useApp();
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [collapsedCompanies, setCollapsedCompanies] = useState<Record<string, boolean>>({});
  const [senders, setSenders] = useState<SenderRow[]>([]);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<SenderForm | null>(null);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);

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

  const openForm = (next: SenderForm) => {
    setForm(next);
    setFormError('');
  };
  const closeForm = () => {
    setForm(null);
    setFormError('');
  };
  const formOpen = form !== null;
  useEffect(() => {
    if (formOpen) formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formOpen, form?.id]);

  const openAdd = () => openForm({ id: null, email: '', name: '', phone: '', company: '', department: '' });
  const openEdit = (s: SenderRow) => openForm({
    id: s.id,
    email: s.email || '',
    name: s.name || '',
    phone: s.phone || '',
    company: s.company || '',
    department: s.department || '',
  });
  const register = (s: Suggestion) => openForm({
    id: null,
    email: s.email || '',
    name: s.name || '',
    phone: '',
    company: s.company || '',
    department: '',
  });

  const submitForm = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || saving) return;
    const email = form.email.trim();
    if (!email) { setFormError('البريد الإلكتروني مطلوب.'); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setFormError('صيغة البريد الإلكتروني غير صالحة.'); return; }
    setSaving(true);
    setFormError('');
    const payload = {
      email,
      name: form.name.trim(),
      phone: form.phone.trim(),
      company: form.company.trim(),
      department: form.department.trim(),
    };
    try {
      if (form.id) {
        await api.updateSender(form.id, payload);
        toast('تم تحديث بيانات المرسل.', 'success');
      } else {
        await api.saveSender(payload);
        toast('تم حفظ المرسل في السجل.', 'success');
      }
      setForm(null);
      await load();
    } catch (err: any) {
      setFormError(err?.message || 'تعذر حفظ المرسل.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('حذف هذا المرسل من السجل؟')) return;
    try { await api.deleteSender(id); setSenders((list) => list.filter((x) => x.id !== id)); await load(); }
    catch (e: any) { toast(e?.message || 'تعذر الحذف.', 'error'); }
  };

  const query = normalizeArabic(search.trim());

  const companyOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of senders) { const c = (s.company || '').trim(); if (c) set.add(c); }
    for (const s of suggestions) { const c = (s.company || '').trim(); if (c) set.add(c); }
    for (const e of emails) { const c = (e.company || '').trim(); if (c && c !== 'غير محدد') set.add(c); }
    return [...set].sort((a, b) => a.localeCompare(b, 'ar'));
  }, [senders, suggestions, emails]);

  // Registered senders are listed under their insurance company name.
  const senderGroups = useMemo(() => {
    const map = new Map<string, SenderRow[]>();
    for (const s of senders) {
      if (query) {
        const hay = normalizeArabic([s.name, s.email, s.phone || '', s.company || '', s.department || ''].join(' '));
        if (!hay.includes(query)) continue;
      }
      const company = (s.company || '').trim() || NO_COMPANY;
      const list = map.get(company);
      if (list) list.push(s);
      else map.set(company, [s]);
    }
    return [...map.entries()]
      .map(([company, list]) => ({
        company,
        senders: list.slice().sort((a, b) => (a.name || a.email).localeCompare(b.name || b.email, 'ar')),
      }))
      .sort((a, b) => {
        if (a.company === NO_COMPANY && b.company !== NO_COMPANY) return 1;
        if (b.company === NO_COMPANY && a.company !== NO_COMPANY) return -1;
        return a.company.localeCompare(b.company, 'ar');
      });
  }, [senders, query]);

  const visibleSuggestions = useMemo(() => {
    if (!query) return suggestions;
    return suggestions.filter((s) => normalizeArabic([s.name, s.email, s.company].join(' ')).includes(query));
  }, [suggestions, query]);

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
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث عن جهة أو مرسل أو هاتف" />
          </div>
        </div>
      </header>

      <div className="card" style={{padding:16, marginBottom:16}}>
        <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,flexWrap:'wrap',marginBottom:12}}>
          <div>
            <h3 style={{margin:0,display:'flex',alignItems:'center',gap:8}}><Users size={18} /> سجل المرسلين</h3>
            <p className="page-sub" style={{margin:'4px 0 0'}}>المرسلون المسجلون مجمّعون حسب شركة التأمين. الاسم والهاتف وشركة التأمين والشعبة حقول اختيارية ويمكن تعديل أي مرسل لاحقًا.</p>
          </div>
          <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
            <button type="button" className="btn btn-primary btn-sm" onClick={openAdd}><Plus size={14} /> إضافة مرسل</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()} disabled={loading}>{loading ? '...' : 'تحديث'}</button>
          </div>
        </div>

        {form && (
          <div ref={formRef} className="sender-form-panel">
            <div className="sender-form-head">
              <div>
                <h4>{form.id ? 'تعديل بيانات المرسل' : 'إضافة مرسل إلى السجل'}</h4>
                <p className="field-hint">البريد الإلكتروني مطلوب فقط، وبقية الحقول اختيارية ويمكن ملؤها الآن أو لاحقًا.</p>
              </div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={closeForm} aria-label="إغلاق"><X size={15} /> إلغاء</button>
            </div>
            <form onSubmit={submitForm}>
              <div className="sender-form-grid">
                <div className="field">
                  <label htmlFor="sender-email">البريد الإلكتروني *</label>
                  <input id="sender-email" dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="sender@example.com" required />
                </div>
                <div className="field">
                  <label htmlFor="sender-name">الاسم</label>
                  <input id="sender-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="اختياري" />
                </div>
                <div className="field">
                  <label htmlFor="sender-phone">الهاتف</label>
                  <input id="sender-phone" dir="ltr" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+212..." />
                </div>
                <div className="field">
                  <label htmlFor="sender-company">شركة التأمين</label>
                  <input id="sender-company" value={form.company} onChange={(e) => setForm({ ...form, company: e.target.value })} placeholder="اختياري" list="sender-companies" />
                  <datalist id="sender-companies">
                    {companyOptions.map((c) => <option key={c} value={c} />)}
                  </datalist>
                </div>
                <div className="field">
                  <label htmlFor="sender-department">الشعبة</label>
                  <input id="sender-department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} placeholder="الشعبة / القسم (اختياري)" />
                </div>
              </div>
              {formError && <div className="form-error">{formError}</div>}
              <div className="form-actions">
                <button className="btn btn-primary btn-sm" type="submit" disabled={saving}>{saving ? 'جارٍ الحفظ…' : form.id ? 'حفظ التعديلات' : 'حفظ المرسل'}</button>
                <button className="btn btn-ghost btn-sm" type="button" onClick={closeForm} disabled={saving}>إلغاء</button>
              </div>
            </form>
          </div>
        )}

        {visibleSuggestions.length > 0 && (
          <div style={{marginBottom:14}}>
            <div style={{fontSize:13,fontWeight:700,marginBottom:8,color:'#7a5b12'}}>مرسلون جدد مقترحون (غير مسجلين)</div>
            <div style={{display:'grid',gap:8}}>
              {visibleSuggestions.slice(0, 8).map((s) => (
                <div key={s.email} style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px',border:'1px solid #eadfbf',background:'#fffaf0',borderRadius:10,flexWrap:'wrap'}}>
                  <span className="contact-avatar">{initials(s.name || s.email)}</span>
                  <div style={{minWidth:0,flex:1}}>
                    <div style={{fontWeight:600}}>{s.name || s.email}</div>
                    <div style={{fontSize:12,color:'#6b7280'}} dir="ltr">{s.email}</div>
                    <div style={{fontSize:12,color:'#6b7280'}}>{s.company || 'جهة غير محددة'}{s.count ? ` • ${s.count} رسالة` : ''}</div>
                  </div>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => register(s)}><UserPlus size={14} /> تسجيل</button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div style={{fontSize:13,fontWeight:700,marginBottom:8}}>المسجلون ({senders.length}){query ? ` — النتائج (${senderGroups.reduce((n, g) => n + g.senders.length, 0)})` : ''}</div>
          {senders.length === 0 ? (
            <div style={{fontSize:13,color:'#6b7280',padding:'8px 0'}}>لا يوجد مرسلون مسجلون بعد. أضف مرسلًا جديدًا أو سجّل من الاقتراحات أعلاه.</div>
          ) : senderGroups.length === 0 ? (
            <div style={{fontSize:13,color:'#6b7280',padding:'8px 0'}}>لا يوجد مرسلون مسجلون مطابقون للبحث.</div>
          ) : (
            <div className="sender-registry-groups">
              {senderGroups.map((grp) => {
                const isCollapsed = Boolean(collapsedCompanies[grp.company]);
                return (
                  <section key={grp.company} className="sender-registry-group">
                    <button
                      type="button"
                      className="sender-group-head"
                      onClick={() => setCollapsedCompanies((p) => ({ ...p, [grp.company]: !p[grp.company] }))}
                      aria-expanded={!isCollapsed}
                    >
                      <span className="sender-group-icon"><Building2 size={15} /></span>
                      <strong>{grp.company}</strong>
                      <span className="sender-group-count">{grp.senders.length}</span>
                      <ChevronDown size={16} className={cn('sender-group-chev', isCollapsed && 'collapsed')} />
                    </button>
                    {!isCollapsed && (
                      <div className="sender-registry-list">
                        {grp.senders.map((s) => (
                          <div key={s.id} className="sender-registry-row">
                            <span className="contact-avatar">{initials(s.name || s.email)}</span>
                            <div className="sender-registry-main">
                              <div className="sender-registry-title">
                                <strong>{s.name || s.email}</strong>
                                <span className="tag"><Check size={11} /> مسجل</span>
                              </div>
                              <div className="sender-registry-meta">
                                <span dir="ltr"><Mail size={12} /> {s.email}</span>
                                {s.phone && <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} dir="ltr"><Phone size={12} /> {s.phone}</a>}
                                {s.department && <span><Users size={12} /> الشعبة: {s.department}</span>}
                                {!s.phone && !s.department && <em>لا توجد بيانات إضافية</em>}
                              </div>
                            </div>
                            <div className="sender-registry-actions">
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => openEdit(s)}><Pencil size={14} /> تعديل المرسل</button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove(s.id)}><Trash2 size={14} /> حذف</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })}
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
