import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, BellRing, Building2, CalendarClock, Check, CheckCheck,
  ChevronLeft, ChevronRight, Clock, FileText, Inbox, ListChecks, Loader2, Mail, MailOpen,
  Paperclip, RefreshCw, Reply, Search, Send, Sparkles, Trash2, X,
} from 'lucide-react';
import { api } from '../api';
import { useApp } from '../AppContext';
import type { CategoryId, Email, PriorityId } from '../types';
import { CATEGORY_LABELS, CATEGORY_ORDER, PRIORITY_LABELS, PRIORITY_ORDER, WHATSAPP_CHANNEL_LABELS } from '../constants';
import { cn, deadlineDayDiff, deadlineLabel, deadlineTone, formatDateTime, formatRelative, initials, normalizeArabic, truncate } from '../utils';
import { AttachmentModal } from './AttachmentModal';
import { Composer } from './Composer';

function senderTone(s: string) {
  let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return ['slate', 'teal', 'amber', 'navy', 'olive'][h % 5];
}
function notificationKey(email: Email) {
  const d = new Date(email.deadline || ''); if (!Number.isFinite(d.getTime())) return '';
  return `${email.id}:${d.toISOString().slice(0, 10)}`;
}

export function InboxPage() {
  const { emails, settings, sync, setEmails, setSettings, setSync, mergeNotifications, handleSweep, toast, refresh } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') || '');
  const [filterCategory, setFilterCategory] = useState<'all' | CategoryId>('all');
  const [filterPriority, setFilterPriority] = useState<'all' | PriorityId>('all');
  const [importantOnly, setImportantOnly] = useState(false);
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [sortBy, setSortBy] = useState<'date' | 'priority'>('date');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [busy, setBusy] = useState<Record<string, string | null>>({});
  const [syncing, setSyncing] = useState(false);
  const [composer, setComposer] = useState<{ emailId: string; templateId: string | null } | null>(null);
  const [attachmentModal, setAttachmentModal] = useState<{ emailId: string; attachmentId: string } | null>(null);

  useEffect(() => { const q = searchParams.get('q') || ''; if (q) setSearch(q); }, [searchParams]);

  const selectedEmail = useMemo(() => emails.find((e) => e.id === selectedId) || null, [emails, selectedId]);
  const filtered = useMemo(() => {
    const q = normalizeArabic(search.trim());
    const priorityRank: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
    const rows = emails.filter((e) => {
      if (filterCategory !== 'all' && e.category !== filterCategory) return false;
      if (filterPriority !== 'all' && e.priority !== filterPriority) return false;
      if (importantOnly && e.priority !== 'urgent' && e.priority !== 'high') return false;
      if (onlyUnread && e.isRead) return false;
      if (!q) return true;
      const hay = normalizeArabic([e.subject, e.from?.name, e.from?.email, e.company, e.clientName, e.claimNumber, e.summary, e.body, ...(e.instructions || []), ...(e.attachments || []).flatMap((a) => [a.filename, a.summary])].filter(Boolean).join(' '));
      return hay.includes(q);
    });
    return rows.sort((a, b) => {
      if (sortBy === 'priority') {
        const pa = priorityRank[a.priority] ?? 9; const pb = priorityRank[b.priority] ?? 9;
        if (pa !== pb) return pa - pb;
        const ca = CATEGORY_ORDER.indexOf(a.category as any); const cb = CATEGORY_ORDER.indexOf(b.category as any);
        if (ca !== cb) return (ca === -1 ? 99 : ca) - (cb === -1 ? 99 : cb);
      }
      return new Date(b.date || b.createdAt || 0).getTime() - new Date(a.date || a.createdAt || 0).getTime();
    });
  }, [emails, search, filterCategory, filterPriority, importantOnly, onlyUnread, sortBy]);

  const unreadCount = emails.filter((e) => !e.isRead).length;
  const importantCount = emails.filter((e) => e.priority === 'urgent' || e.priority === 'high').length;
  const lastSyncAt = useMemo(() => {
    const stamps = [
      ...Object.values(sync?.mailboxes || {}).map((m) => m.lastSyncAt),
      ...(settings.mailboxes || []).map((m) => m.lastSyncAt),
    ]
      .filter((v): v is string => Boolean(v))
      .map((v) => new Date(v).getTime())
      .filter((t) => Number.isFinite(t));
    return stamps.length ? new Date(Math.max(...stamps)).toISOString() : null;
  }, [sync, settings.mailboxes]);
  const patchLocal = (id: string, fn: (e: Email) => Email) => setEmails((prev) => prev.map((e) => (e.id === id ? fn(e) : e)));
  const setBusyFor = (id: string, v: string | null) => setBusy((p) => ({ ...p, [id]: v }));

  const selectEmail = async (email: Email) => {
    setSelectedId(email.id);
    if (!email.isRead) {
      patchLocal(email.id, (e) => ({ ...e, isRead: true }));
      try { const res = await api.patchEmail(email.id, { isRead: true }); patchLocal(email.id, () => res.email); } catch { /* ignore */ }
    }
  };

  const toggleRead = async (email: Email) => {
    const next = !email.isRead;
    patchLocal(email.id, (e) => ({ ...e, isRead: next }));
    try { const res = await api.patchEmail(email.id, { isRead: next }); patchLocal(email.id, () => res.email); }
    catch { patchLocal(email.id, (e) => ({ ...e, isRead: !next })); }
  };
  const toggleReplied = async (email: Email) => {
    const next = !email.isReplied;
    patchLocal(email.id, (e) => ({ ...e, isReplied: next }));
    try { const res = await api.patchEmail(email.id, { isReplied: next }); patchLocal(email.id, () => res.email); }
    catch { patchLocal(email.id, (e) => ({ ...e, isReplied: !next })); }
  };
  const patchCategory = async (email: Email, category: CategoryId) => { if (category === email.category) return; patchLocal(email.id, (e) => ({ ...e, category })); try { const res = await api.patchEmail(email.id, { category }); patchLocal(email.id, () => res.email); } catch { toast('تعذر تحديث التصنيف.', 'error'); } };
  const patchPriority = async (email: Email, priority: PriorityId) => { if (priority === email.priority) return; patchLocal(email.id, (e) => ({ ...e, priority })); try { const res = await api.patchEmail(email.id, { priority }); patchLocal(email.id, () => res.email); } catch { toast('تعذر تحديث الأولوية.', 'error'); } };
  const patchDeadline = async (email: Email, v: string) => { const deadline = v ? new Date(`${v}T09:00:00`).toISOString() : null; patchLocal(email.id, (e) => ({ ...e, deadline })); try { const res = await api.patchEmail(email.id, { deadline }); patchLocal(email.id, () => res.email); } catch { toast('تعذر تحديث المهلة.', 'error'); } };
  const analyzeEmail = async (email: Email) => { setBusyFor(email.id, 'analyze'); try { const res = await api.analyzeEmail(email.id); patchLocal(email.id, () => res.email); toast(res.warning || 'تم تحديث تحليل الرسالة.', res.warning ? 'warning' : 'success'); } catch (err) { toast(err instanceof Error ? err.message : 'تعذر تحليل الرسالة.', 'error'); } finally { setBusyFor(email.id, null); } };
  const notifyWhatsApp = async (email: Email) => { setBusyFor(email.id, 'wa'); try { const res = await api.notifyEmail(email.id, true); patchLocal(email.id, () => res.email); setSettings(res.settings); mergeNotifications(res.notifications); toast(res.message, res.ok ? 'success' : 'warning'); } catch (err) { toast(err instanceof Error ? err.message : 'تعذر إرسال إشعار واتساب.', 'error'); } finally { setBusyFor(email.id, null); } };
  const deleteEmail = async (email: Email) => { const ok = window.confirm('حذف هذه الرسالة من الواجهة؟ لن تُحذف من Gmail ولن تتم مزامنتها مرة أخرى.'); if (!ok) return; setBusyFor(email.id, 'delete'); try { await api.deleteEmail(email.id); setEmails((list) => list.filter((e) => e.id !== email.id)); setSelectedId((id) => (id === email.id ? null : id)); setSelectedIds((s) => { const n = new Set(s); n.delete(email.id); return n; }); toast('تم حذف الرسالة من الواجهة.', 'success'); } catch (err) { toast(err instanceof Error ? err.message : 'تعذر حذف الرسالة.', 'error'); } finally { setBusyFor(email.id, null); } };

  const toggleSelect = (id: string) => setSelectedIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toggleSelectAllVisible = () => setSelectedIds((prev) => {
    const visible = filtered.map((e) => e.id);
    const allSelected = visible.length > 0 && visible.every((id) => prev.has(id));
    const n = new Set(prev);
    for (const id of visible) { if (allSelected) n.delete(id); else n.add(id); }
    return n;
  });
  const bulkDelete = async () => {
    const ids = filtered.filter((e) => selectedIds.has(e.id)).map((e) => e.id);
    if (!ids.length) { toast('حدد رسائل أولاً.', 'info'); return; }
    const ok = window.confirm('حذف ' + ids.length + ' رسالة من الواجهة؟ لن تُحذف من Gmail ولن تتم مزامنتها مرة أخرى.');
    if (!ok) return;
    setBulkBusy(true);
    try {
      const res = await api.bulkDeleteEmails(ids);
      const gone = new Set(res.removed || ids);
      setEmails((list) => list.filter((e) => !gone.has(e.id)));
      setSelectedIds((prev) => { const n = new Set(prev); for (const id of gone) n.delete(id); return n; });
      setSelectedId((id) => (id && gone.has(id) ? null : id));
      toast('تم حذف ' + (res.count || ids.length) + ' رسالة من الواجهة.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حذف الرسائل.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };
  const syncNow = async () => {
    setSyncing(true);
    try {
      const res = await api.syncAll();
      setEmails(res.emails); setSettings(res.settings); setSync(res.sync);
      const added = (res.results || []).reduce((sum, r) => sum + (Number(r.added) || 0), 0);
      if (res.ok) { setSortBy('priority'); toast(added > 0 ? `تمت المزامنة: ${added} رسالة جديدة.` : 'تمت المزامنة مع Gmail؛ لا رسائل جديدة.', 'success'); }
      else toast(res.error || (res.results || []).find((r: any) => r.error)?.error || 'تعذرت مزامنة Gmail.', 'warning');
      for (const r of (res.results || [])) if (r.whatsapp) handleSweep(r.whatsapp);
    } catch (err) { toast(err instanceof Error ? err.message : 'تعذرت مزامنة Gmail.', 'error'); } finally { setSyncing(false); }
  };
  const moveSelection = (delta: number) => { if (!filtered.length) return; const idx = filtered.findIndex((e) => e.id === selectedId); const nextIdx = idx === -1 ? 0 : Math.min(filtered.length - 1, Math.max(0, idx + delta)); const next = filtered[nextIdx]; if (next) void selectEmail(next); };

  const composerEmail = composer ? emails.find((e) => e.id === composer.emailId) || null : null;
  const attachmentEmail = attachmentModal ? emails.find((e) => e.id === attachmentModal.emailId) || null : null;
  const attachmentTarget = attachmentEmail?.attachments.find((a) => a.id === attachmentModal?.attachmentId) || null;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">مساحة عمل البريد القانوني</span>
          <h1>البريد الوارد</h1>
          <p className="page-sub">{emails.length} رسالة · {unreadCount} غير مقروءة{importantCount > 0 ? ` · ${importantCount} مستعجلة أو ذات أولوية` : ''}{sortBy === 'priority' ? ' · مرتّبة حسب الأولوية' : ''}</p>
          <p className="field-hint" style={{ marginTop: 6 }}>
            هذا التطبيق يجلب البريد من Gmail ويحلّله ويقترح الجواب فقط، بدون التأثير على علبة Gmail الأصلية.
          </p>
          <p className="last-sync-line">
            <Clock size={13} /> آخر مزامنة: <strong>{lastSyncAt ? formatDateTime(lastSyncAt) : 'لم تتم المزامنة بعد'}</strong>
            {syncing && <span className="last-sync-busy">• جارٍ المزامنة الآن…</span>}
          </p>
        </div>
        <div className="head-actions">
          <a className="btn btn-ghost" href="https://mail.google.com/mail/u/0/#inbox" target="_blank" rel="noreferrer"><MailOpen size={16} /> فتح Gmail</a>
          <button type="button" className="btn btn-ghost" onClick={() => void refresh()}><RefreshCw size={16} /> تحديث</button>
          <button type="button" className="btn btn-primary" onClick={() => void syncNow()} disabled={syncing || !settings.mailboxes.some((m) => m.hasPassword)}>
            {syncing ? <Loader2 size={16} className="spin" /> : <Mail size={16} />} {syncing ? 'جارٍ المزامنة…' : 'مزامنة Gmail'}
          </button>
        </div>
      </header>

      <div className="filters-bar">
        <div className="search-box"><Search size={16} /><input type="search" value={search} onChange={(e) => { setSearch(e.target.value); if (searchParams.get('q')) setSearchParams({}); }} placeholder="ابحث بالمرسل، الشركة، الموضوع، رقم الملف…" /></div>
        <div className="filter-row">
          <select value={filterCategory} onChange={(e) => setFilterCategory(e.target.value as any)} aria-label="التصنيف"><option value="all">كل التصنيفات</option>{CATEGORY_ORDER.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select>
          <select value={filterPriority} onChange={(e) => { setFilterPriority(e.target.value as any); setImportantOnly(false); }} aria-label="الأولوية"><option value="all">كل الأولويات</option>{PRIORITY_ORDER.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}</select>
          <button type="button" className={cn('chip chip-important', importantOnly && 'active')} onClick={() => { setImportantOnly((v) => !v); setFilterPriority('all'); }} title="عرض الرسائل العاجلة والمرتفعة الأولوية فقط">
            <AlertTriangle size={13} /> المستعجلة وذات الأولوية
            {importantCount > 0 && <span className="chip-count">{importantCount}</span>}
          </button>
          <button type="button" className={cn('chip', onlyUnread && 'active')} onClick={() => setOnlyUnread((v) => !v)}>غير المقروءة</button>
          <button type="button" className={cn('chip', sortBy === 'priority' && 'active')} onClick={() => setSortBy((v) => v === 'priority' ? 'date' : 'priority')}>حسب الأولوية</button>
        </div>
      </div>

      <div className={cn('inbox-grid', selectedEmail && 'detail-open')}>
        <section className="inbox-list" aria-label="قائمة الرسائل">
          <div style={{display:'flex',alignItems:'center',gap:10,padding:'10px 12px',borderBottom:'1px solid var(--line,#e5e7eb)',background:'var(--card,#fff)',position:'sticky',top:0,zIndex:2,flexWrap:'wrap'}}>
            <label style={{display:'inline-flex',alignItems:'center',gap:8,fontSize:13,cursor:'pointer'}}>
              <input type="checkbox" checked={filtered.length>0 && filtered.every(e=>selectedIds.has(e.id))} onChange={toggleSelectAllVisible} />
              <span>تحديد الكل</span>
            </label>
            <span style={{fontSize:12,color:'var(--muted,#6b7280)'}}>{selectedIds.size > 0 ? (selectedIds.size + ' محددة') : ''}</span>
            <div style={{marginInlineStart:'auto'}}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void bulkDelete()} disabled={bulkBusy || selectedIds.size===0} title="حذف الرسائل المحددة من الواجهة فقط">
                {bulkBusy ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />} حذف المحدد
              </button>
            </div>
          </div>
          {filtered.length === 0 ? (
            <div className="empty-state"><Inbox size={34} /><h3>لا توجد رسائل مطابقة</h3><p>جرّب تعديل البحث أو إلغاء بعض الفلاتر.</p></div>
          ) : (
            <ul className="mail-list">
              {filtered.map((email) => {
                const isSelected = email.id === selectedId;
                const tone = senderTone(email.from?.email || email.from?.name || email.id);
                const dlTone = deadlineTone(email.deadline);
                const waSent = Boolean(email.whatsapp && email.whatsapp.key === notificationKey(email));
                return (
                  <li key={email.id}>
                    <article className={cn('mail-item', `pri-${email.priority}`, !email.isRead && 'unread', email.isReplied && 'replied', isSelected && 'selected')} onClick={() => void selectEmail(email)} tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void selectEmail(email); } }}>
                      <div style={{display:'flex',alignItems:'flex-start',paddingTop:4}} onClick={(e)=>e.stopPropagation()}>
                        <input type="checkbox" checked={selectedIds.has(email.id)} onChange={() => toggleSelect(email.id)} aria-label="تحديد الرسالة" />
                      </div>
                      <div className={cn('avatar', `tone-${tone}`)}>{initials(email.from?.name || email.from?.email)}</div>
                      <div className="mail-main">
                        <div className="mail-top">
                          <span className="mail-from">{email.from?.name || email.from?.email}</span>
                          {email.company && <span className="mail-company">{email.company}</span>}
                          <span className="mail-date" title={formatDateTime(email.date)}>{formatRelative(email.date)}</span>
                        </div>
                        <div className="mail-subject">{!email.isRead && <span className="unread-dot" aria-label="غير مقروءة" />}{email.subject}</div>
                        <p className="mail-snippet">{truncate(email.summary || email.body, 130)}</p>
                        <div className="mail-tags">
                          <span className={`tag tag-cat-${email.category}`}>{CATEGORY_LABELS[email.category]}</span>
                          <span className={`tag tag-pri-${email.priority}`}>{PRIORITY_LABELS[email.priority]}</span>
                          {email.deadline && <span className={`tag tag-deadline-${dlTone}`}><Clock size={12} /> {deadlineLabel(email.deadline)}</span>}
                          {email.isReplied && <span className="tag tag-replied"><CheckCheck size={12} /> تم الرد</span>}
                          {(email.attachments?.length || 0) > 0 && <span className="tag tag-att"><Paperclip size={12} /> {email.attachments.length}</span>}
                          {waSent && <span className={`tag tag-wa-${email.whatsapp?.status}`}><BellRing size={12} /> {email.whatsapp?.status === 'sent' ? 'واتساب' : 'محاكاة'}</span>}
                        </div>
                        {isSelected && (
                          <div className="mail-inline-body" dir={/[\u0600-\u06FF]/.test(email.body || '') ? 'rtl' : 'ltr'} style={{ textAlign: /[\u0600-\u06FF]/.test(email.body || '') ? 'right' : 'left' }}>
                            <div className="mail-inline-body-head"><MailOpen size={14} /> نص الرسالة</div>
                            <div className="mail-inline-body-text">{email.body || '(لا يوجد نص)'}</div>
                          </div>
                        )}
                      </div>
                    </article>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="inbox-detail" aria-label="تفاصيل الرسالة">
          {!selectedEmail ? (
            <div className="detail-placeholder"><img src="/bureau-direction-small.png" alt="" aria-hidden="true" /><h3>اختر رسالة لعرض تفاصيلها</h3><p>اقرأ الملخص، صنّف الطلب، حدّد المهلة والأولوية، ثم أرسل تنبيه واتساب أو صِغ الرد.</p></div>
          ) : (
            <EmailDetail
              email={selectedEmail}
              busy={busy[selectedEmail.id]}
              onClose={() => setSelectedId(null)}
              onToggleRead={() => void toggleRead(selectedEmail)}
              onToggleReplied={() => void toggleReplied(selectedEmail)}
              onCategory={(c) => void patchCategory(selectedEmail, c)}
              onPriority={(p) => void patchPriority(selectedEmail, p)}
              onDeadline={(v) => void patchDeadline(selectedEmail, v)}
              onAnalyze={() => void analyzeEmail(selectedEmail)}
              onNotify={() => void notifyWhatsApp(selectedEmail)}
              onDelete={() => void deleteEmail(selectedEmail)}
              onCompose={(templateId = null) => setComposer({ emailId: selectedEmail.id, templateId })}
              onPreviewAttachment={(attachmentId) => setAttachmentModal({ emailId: selectedEmail.id, attachmentId })}
              onPrev={() => moveSelection(-1)}
              onNext={() => moveSelection(1)}
            />
          )}
        </section>
      </div>

      {selectedEmail && (
        <div className={cn('mail-dock', `pri-${selectedEmail.priority}`)} role="region" aria-label="شريط البريد المفتوح">
          <div className="dock-main">
            <div className={cn('avatar avatar-sm', `tone-${senderTone(selectedEmail.from?.email || selectedEmail.id)}`)}>{initials(selectedEmail.from?.name || selectedEmail.from?.email)}</div>
            <div className="dock-text"><strong>{selectedEmail.from?.name || selectedEmail.from?.email}</strong><span title={selectedEmail.subject}>{selectedEmail.subject}</span></div>
            <div className="dock-chips">
              <span className={`tag tag-cat-${selectedEmail.category}`}>{CATEGORY_LABELS[selectedEmail.category]}</span>
              <span className={`tag tag-pri-${selectedEmail.priority}`}>{PRIORITY_LABELS[selectedEmail.priority]}</span>
              {selectedEmail.deadline && <span className={`tag tag-deadline-${deadlineTone(selectedEmail.deadline)}`}><Clock size={12} /> {deadlineLabel(selectedEmail.deadline)}</span>}
            </div>
          </div>
          <div className="dock-actions">
            <button type="button" className="dock-btn" onClick={() => moveSelection(-1)} title="الرسالة السابقة"><ChevronRight size={18} /></button>
            <button type="button" className="dock-btn" onClick={() => moveSelection(1)} title="الرسالة التالية"><ChevronLeft size={18} /></button>
            <button type="button" className="dock-btn" onClick={() => void analyzeEmail(selectedEmail)} disabled={busy[selectedEmail.id] === 'analyze'} title="تحليل / إعادة تحليل">{busy[selectedEmail.id] === 'analyze' ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}</button>
            <button type="button" className="dock-btn" onClick={() => void notifyWhatsApp(selectedEmail)} disabled={busy[selectedEmail.id] === 'wa'} title="إرسال إشعار واتساب">{busy[selectedEmail.id] === 'wa' ? <Loader2 size={17} className="spin" /> : <BellRing size={17} />}</button>
            <button type="button" className="dock-btn" onClick={() => void toggleRead(selectedEmail)} title={selectedEmail.isRead ? 'تعليم كغير مقروءة' : 'تعليم كمقروءة'}>{selectedEmail.isRead ? <MailOpen size={17} /> : <Mail size={17} />}</button>
            <button type="button" className="dock-btn dock-primary" onClick={() => setComposer({ emailId: selectedEmail.id, templateId: null })}><Reply size={17} /><span>صياغة الرد</span></button>
            <button type="button" className="dock-btn dock-close" onClick={() => setSelectedId(null)} title="إغلاق الرسالة"><X size={17} /></button>
          </div>
        </div>
      )}

      {composerEmail && <Composer email={composerEmail} initialTemplateId={composer?.templateId || null} onClose={() => setComposer(null)} />}
      {attachmentEmail && attachmentTarget && (
        <AttachmentModal email={attachmentEmail} attachment={attachmentTarget} onClose={() => setAttachmentModal(null)} />
      )}
    </div>
  );
}

interface DetailProps {
  email: Email;
  busy?: string | null;
  onClose: () => void;
  onToggleRead: () => void;
  onToggleReplied: () => void;
  onCategory: (c: CategoryId) => void;
  onPriority: (p: PriorityId) => void;
  onDeadline: (v: string) => void;
  onAnalyze: () => void;
  onNotify: () => void;
  onDelete: () => void;
  onCompose: (templateId?: string | null) => void;
  onPreviewAttachment: (attachmentId: string) => void;
  onPrev: () => void;
  onNext: () => void;
}

function EmailDetail({ email, busy, onClose, onToggleRead, onToggleReplied, onCategory, onPriority, onDeadline, onAnalyze, onNotify, onDelete, onCompose, onPreviewAttachment, onPrev, onNext }: DetailProps) {
  const { templates, settings } = useApp();
  const dlTone = deadlineTone(email.deadline);
  const waState = email.whatsapp;
  const waChannelLabel = waState ? (WHATSAPP_CHANNEL_LABELS[waState.channel] || waState.channel) : '';
  const tenantOptions = useMemo(() => templates.filter((t) => t.category === email.category), [templates, email.category]);
  const waCurrent = Boolean(waState && waState.key === notificationKey(email));
  const ddiff = deadlineDayDiff(email.deadline);
  const waRelevant = email.priority === 'urgent' && ddiff !== null && ddiff >= 0 && ddiff <= 2;
  const instructions = email.instructions || [];
  const otherKeyPoints = (email.keyPoints || []).filter((p) => !instructions.includes(p));
  const instructionsFromAttachments = email.instructionsSource === 'attachments' || email.instructionsSource === 'both';
  const hasAnalysis = Boolean(email.summary || otherKeyPoints.length || instructions.length || email.action);

  return (
    <div className={cn('detail-card', `pri-${email.priority}`)}>
      <div className="detail-topbar">
        <button type="button" className="btn btn-ghost btn-sm detail-back" onClick={onClose}><ArrowLeft size={16} /> القائمة</button>
        <div className="detail-nav" aria-label="التنقل بين الرسائل">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onPrev} title="الرسالة السابقة"><ChevronRight size={15} /> السابقة</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onNext} title="الرسالة التالية">التالية <ChevronLeft size={15} /></button>
        </div>
        <div className="detail-top-actions">
          <button type="button" className="btn btn-ghost btn-sm" onClick={onToggleRead}>{email.isRead ? <MailOpen size={15} /> : <Mail size={15} />} {email.isRead ? 'تعليم كغير مقروءة' : 'تعليم كمقروءة'}</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onDelete} disabled={busy==='delete'} title="حذف من الواجهة (لن يحذف من Gmail)">{busy==='delete' ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />} حذف</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onCompose(null)}><Reply size={15} /> صياغة الرد</button>
        </div>
      </div>

      <div className="detail-head compact">
        <div className={cn('avatar avatar-lg', `tone-${senderTone(email.from?.email || email.id)}`)}>{initials(email.from?.name || email.from?.email)}</div>
        <div className="detail-head-main">
          <div className="detail-subject-row">
            <h2>{email.subject}</h2>
            <span className={`tag tag-pri-${email.priority} tag-lg`}>{PRIORITY_LABELS[email.priority]}</span>
          </div>
          <div className="detail-meta">
            <span className="meta-sender"><strong>{email.from?.name || 'مرسل غير معروف'}</strong>{email.from?.email && <span className="meta-email" dir="ltr">&lt;{email.from.email}&gt;</span>}</span>
            <span className="meta-date"><Clock size={13} /> {formatDateTime(email.date)}</span>
          </div>
          <div className="detail-badges">
            <span className={`tag tag-cat-${email.category}`}>{CATEGORY_LABELS[email.category]}</span>
            {email.company && <span className="tag tag-company"><Building2 size={12} /> {email.company}</span>}
            {email.claimNumber && <span className="tag tag-claim">ملف: {email.claimNumber}</span>}
          </div>
        </div>
      </div>

      {email.analysisWarning && <div className="notice notice-warning"><AlertTriangle size={15} /> {email.analysisWarning}</div>}

      <div className="detail-side-only">
        {email.attachments && email.attachments.length > 0 && (
          <section className="control-card">
            <div className="section-title"><Paperclip size={16} /><h3>المرفقات ({email.attachments.length})</h3></div>
            <ul className="attachments-list">
              {email.attachments.map((a) => (
                <li key={a.id}>
                  <button type="button" className="attachment-card" onClick={() => onPreviewAttachment(a.id)}>
                    <span className="att-icon"><FileText size={18} /></span>
                    <span className="att-meta">
                      <strong>{a.filename}</strong>
                      <em>{a.contentType || 'مرفق'}</em>
                      {typeof a.extractedChars === 'number' && a.extractedChars >= 25 ? (
                        <span className="att-extract-note">
                          <Check size={11} /> تم تحليل المرفق واستخراج النص{a.extractionMethod === 'pdf-ocr' || a.extractionMethod === 'image-ocr' ? ' (OCR)' : ''}
                        </span>
                      ) : a.analyzedAt ? (
                        <span className="att-extract-note warn">
                          <AlertTriangle size={11} /> {a.extractionWarning || 'لم يُستخرج نص من المرفق'}
                        </span>
                      ) : null}
                      {a.summary && <span className="att-summary-snippet">{a.summary}</span>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {hasAnalysis && (
          <section className="ai-summary control-card">
            <div className="section-title"><Sparkles size={16} /><h3>التحليل</h3></div>
            {email.summary && <p className="summary-text">{email.summary}</p>}
            {instructions.length > 0 && (
              <div>
                <div className="instructions-head">
                  <ListChecks size={14} />
                  التعليمات المستخرجة {instructionsFromAttachments ? 'من المرفقات' : 'من الرسالة'}
                </div>
                <ul className="instructions-list">
                  {instructions.map((tip, i) => <li key={i}>{tip}</li>)}
                </ul>
              </div>
            )}
            {otherKeyPoints.length > 0 && <ul className="key-points">{otherKeyPoints.map((p, i) => <li key={i}>{p}</li>)}</ul>}
            {email.action && <div className="action-box"><span className="action-label">الإجراء المقترح:</span><p>{email.action}</p></div>}
            <button type="button" className="btn btn-soft btn-block" onClick={onAnalyze} disabled={busy === 'analyze'} style={{marginTop:10}}>{busy === 'analyze' ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} إعادة التحليل</button>
          </section>
        )}
        {!hasAnalysis && (
          <section className="control-card">
            <div className="section-title"><Sparkles size={16} /><h3>التحليل</h3></div>
            <p className="wa-muted">لم يتم التحليل بعد.</p>
            <button type="button" className="btn btn-soft btn-block" onClick={onAnalyze} disabled={busy === 'analyze'}>{busy === 'analyze' ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} تحليل الآن</button>
          </section>
        )}

        <section className="control-card">
          <h3>الأولوية</h3>
          <div className="field"><label>الأولوية (تلقائي)</label><select value={email.priority} onChange={(e) => onPriority(e.target.value as PriorityId)}>{PRIORITY_ORDER.map((p) => <option key={p} value={p}>{PRIORITY_LABELS[p]}</option>)}</select></div>
          <div className="field"><label>المهلة / تاريخ الإجراء</label><input type="date" value={email.deadline ? email.deadline.slice(0, 10) : ''} onChange={(e) => onDeadline(e.target.value)} /></div>
          {email.priorityReason && <p className="reason-note"><AlertTriangle size={13} /> {email.priorityReason}</p>}
          {email.deadline && <p className={cn('deadline-note', `tone-${dlTone}`)}><Clock size={13} /> {deadlineLabel(email.deadline)}</p>}
        </section>

        <section className="control-card">
          <h3>التصنيف</h3>
          <div className="field"><label>الصنف (تلقائي)</label><select value={email.category} onChange={(e) => onCategory(e.target.value as CategoryId)}>{CATEGORY_ORDER.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}</select></div>
        </section>

        <section className="control-card">
          <h3><Reply size={15} /> اقتراح الرد</h3>
          <p className="wa-hint">اختر قالبًا ثم افتح محرر الرد.</p>
          <div className="field">
            <label>نموذج الرد</label>
            <select value="" onChange={(e) => { if (e.target.value) onCompose(e.target.value); }}>
              <option value="">اختر قالبًا…</option>
              {templates.map((t) => <option key={t.id} value={t.id}>{t.name} ({CATEGORY_LABELS[t.category]})</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-primary btn-block" onClick={() => onCompose(null)}><Reply size={15} /> فتح محرر الرد</button>
        </section>

        <section className={cn('control-card', 'wa-card', waCurrent && waState?.status === 'sent' && 'wa-sent', waCurrent && waState?.status === 'simulated' && 'wa-simulated', waCurrent && waState?.status === 'failed' && 'wa-failed')}>
          <h3><BellRing size={15} /> إشعار واتساب</h3>
          {waCurrent && waState ? (
            <div className={cn('wa-status', `wa-status-${waState.status}`)}>
              <span className="wa-status-label">{waState.status === 'sent' ? 'تم إرسال الإشعار' : waState.status === 'simulated' ? 'سُجّل (محاكاة)' : 'فشل الإرسال'}</span>
              <p>{waState.status === 'failed' ? `تعذر الإرسال: ${waState.error || 'خطأ غير معروف'}` : `إلى ${waState.to} — ${formatRelative(waState.at)}`}</p>
            </div>
          ) : <p className="wa-muted">عند تصنيف الرسالة «أولوية قصوى (عاجل)» يُرسل واتساب تلقائيًا.</p>}
          <button type="button" className="btn btn-ghost btn-block" onClick={onNotify} disabled={busy === 'wa' || !settings.whatsapp?.enabled || !settings.whatsapp?.phone}>
            {busy === 'wa' ? <Loader2 size={15} className="spin" /> : <Send size={15} />} إرسال / إعادة المحاولة
          </button>
        </section>
      </div>
    </div>
  );
}
