import { useMemo, useState } from 'react';
import {
  Archive as ArchiveIcon,
  Building2,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Inbox,
  Loader2,
  Mail,
  PenLine,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useApp } from '../AppContext';
import type { ArchiveItem } from '../types';
import { CATEGORY_LABELS, CATEGORY_ORDER, DELIVERY_LABELS, PRIORITY_LABELS } from '../constants';
import { cn, formatDateTime, formatRelative, normalizeArabic, truncate } from '../utils';

type Filter = 'all' | 'reply' | 'draft' | 'sent' | 'pending';

export function ArchivePage() {
  const { archive, setArchive, toast } = useApp();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const counts = useMemo(
    () => ({
      all: archive.length,
      reply: archive.filter((a) => a.kind === 'reply').length,
      draft: archive.filter((a) => a.kind !== 'reply').length,
      sent: archive.filter((a) => a.sent).length,
      pending: archive.filter((a) => !a.sent).length,
    }),
    [archive],
  );

  const filtered = useMemo(() => {
    const q = normalizeArabic(search.trim());
    return archive.filter((item) => {
      if (filter === 'reply' && item.kind !== 'reply') return false;
      if (filter === 'draft' && item.kind === 'reply') return false;
      if (filter === 'sent' && !item.sent) return false;
      if (filter === 'pending' && item.sent) return false;
      if (!q) return true;
      return normalizeArabic(
        [item.subject, item.body, item.to, item.toName, item.company, CATEGORY_LABELS[item.category], item.fromEmail]
          .filter(Boolean)
          .join(' '),
      ).includes(q);
    });
  }, [archive, search, filter]);

  const selected = useMemo(
    () => filtered.find((a) => a.id === selectedId) || filtered[0] || null,
    [filtered, selectedId],
  );

  const copyItem = async (item: ArchiveItem) => {
    try {
      await navigator.clipboard.writeText(`إلى: ${item.to}\nالموضوع: ${item.subject}\n\n${item.body}`);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === item.id ? null : cur)), 1800);
      toast('نُسخ نص الرسالة إلى الحافظة.', 'success');
    } catch {
      toast('تعذر النسخ إلى الحافظة.', 'warning');
    }
  };

  const removeItem = async (item: ArchiveItem) => {
    if (!window.confirm(`هل تريد حذف «${truncate(item.subject, 50)}» من الأرشيف نهائيًا؟`)) return;
    setDeletingId(item.id);
    try {
      await api.deleteArchive(item.id);
      setArchive((prev) => prev.filter((x) => x.id !== item.id));
      if (selectedId === item.id) setSelectedId(null);
      toast('حُذف العنصر من الأرشيف.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حذف العنصر.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const filters: Array<{ id: Filter; label: string; n: number }> = [
    { id: 'all', label: 'الكل', n: counts.all },
    { id: 'reply', label: 'ردود مرسلة', n: counts.reply },
    { id: 'draft', label: 'مسودات', n: counts.draft },
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">أرشيف المراسلات</span>
          <h1>الأرشيف</h1>
          <p className="page-sub">
            {counts.all} عنصر محفوظ · {counts.sent} مُرسل · {counts.pending} مسودة — كل الردود المحفوظة والمسودات في مكان واحد
          </p>
        </div>
        <div className="head-actions">
          <div className="search-box search-box-sm">
            <Search size={16} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث في الأرشيف…"
              aria-label="بحث في الأرشيف"
            />
            {search && (
              <button type="button" className="icon-btn" onClick={() => setSearch('')} aria-label="مسح البحث">
                <X size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="filter-row archive-filters">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            className={cn('chip', filter === f.id && 'active')}
            onClick={() => setFilter(f.id)}
          >
            {f.label} ({f.n})
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="empty-state card">
          <ArchiveIcon size={34} />
          <h3>الأرشيف فارغ</h3>
          <p>
            {archive.length === 0
              ? 'عند إرسال رد أو حفظ مسودة من نافذة صياغة الرد ستظهر هنا.'
              : 'لا توجد عناصر مطابقة للبحث أو الفلتر الحالي.'}
          </p>
          <Link to="/" className="btn btn-soft btn-sm">
            <Inbox size={15} /> الرجوع إلى الوارد
          </Link>
        </div>
      ) : (
        <div className="archive-layout">
          <section className="archive-list card" aria-label="قائمة الأرشيف">
            <ul>
              {filtered.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    className={cn('archive-row', selected?.id === item.id && 'active')}
                    onClick={() => setSelectedId(item.id)}
                  >
                    <span className={cn('archive-kind', item.kind === 'reply' ? 'kind-reply' : 'kind-draft')}>
                      {item.kind === 'reply' ? <Send size={15} /> : <PenLine size={15} />}
                    </span>
                    <div className="archive-row-main">
                      <div className="archive-row-top">
                        <strong>{truncate(item.subject || '(بدون موضوع)', 70)}</strong>
                        <span className="archive-row-date">{formatRelative(item.createdAt)}</span>
                      </div>
                      <span className="archive-row-to" dir="ltr">
                        {item.to}
                      </span>
                      <p>{truncate(item.body.replace(/\s+/g, ' '), 90)}</p>
                      <div className="mail-tags">
                        <span className={`tag tag-cat-${item.category}`}>{CATEGORY_LABELS[item.category]}</span>
                        <span className={cn('tag', item.sent ? 'tag-sent' : 'tag-draft')}>
                          {item.sent ? <CheckCircle2 size={11} /> : <Clock size={11} />}
                          {item.sent ? DELIVERY_LABELS[item.delivery] || 'أُرسلت' : 'مسودة'}
                        </span>
                        {item.company && (
                          <span className="tag tag-company">
                            <Building2 size={11} /> {item.company}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          {selected && (
            <section className="archive-detail card" aria-label="تفاصيل العنصر">
              <div className="archive-detail-head">
                <div>
                  <span className="eyebrow">{selected.kind === 'reply' ? 'رد محفوظ' : 'مسودة'}</span>
                  <h2>{selected.subject || '(بدون موضوع)'}</h2>
                </div>
                <div className="archive-detail-actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyItem(selected)}>
                    {copiedId === selected.id ? <CheckCircle2 size={15} /> : <Copy size={15} />}
                    {copiedId === selected.id ? 'نُسخ' : 'نسخ'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm btn-danger"
                    onClick={() => void removeItem(selected)}
                    disabled={deletingId === selected.id}
                  >
                    {deletingId === selected.id ? <Loader2 size={15} className="spin" /> : <Trash2 size={15} />}
                    حذف
                  </button>
                </div>
              </div>

              <div className="archive-meta">
                <div>
                  <span>إلى</span>
                  <strong dir="ltr">{selected.toName ? `${selected.toName} — ${selected.to}` : selected.to}</strong>
                </div>
                <div>
                  <span>التاريخ</span>
                  <strong>{formatDateTime(selected.createdAt)}</strong>
                </div>
                <div>
                  <span>الحالة</span>
                  <strong>
                    {selected.sent ? DELIVERY_LABELS[selected.delivery] || 'أُرسلت' : 'مسودة غير مرسلة'}
                  </strong>
                </div>
                <div>
                  <span>التصنيف</span>
                  <strong>
                    <span className={`tag tag-cat-${selected.category}`}>{CATEGORY_LABELS[selected.category]}</span>
                    {selected.priority && (
                      <span className={`tag tag-pri-${selected.priority}`} style={{ marginInlineStart: 6 }}>
                        {PRIORITY_LABELS[selected.priority]}
                      </span>
                    )}
                  </strong>
                </div>
                {selected.company && (
                  <div>
                    <span>الجهة</span>
                    <strong>{selected.company}</strong>
                  </div>
                )}
                {selected.fromEmail && (
                  <div>
                    <span>أُرسلت من</span>
                    <strong dir="ltr">{selected.fromEmail}</strong>
                  </div>
                )}
              </div>

              <div className="archive-body">
                <div className="section-title">
                  <FileText size={16} />
                  <h3>نص الرسالة</h3>
                </div>
                <div className="archive-body-text">{selected.body}</div>
              </div>

              {selected.emailId && (
                <div className="archive-detail-foot">
                  <Link to="/" className="link-more">
                    <Mail size={15} /> عرض الرسالة الأصلية في الوارد
                  </Link>
                  <span className="muted small">{CATEGORY_ORDER.length} تصنيفات معتمدة</span>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
