import { useMemo, useRef, useState } from 'react';
import { Check, Copy, FilePlus2, FileText, Loader2, Save, Scissors, Search, TextSelect, Trash2, Variable } from 'lucide-react';
import { api } from '../api';
import { useApp } from '../AppContext';
import type { CategoryId, Template } from '../types';
import { CATEGORY_LABELS, CATEGORY_ORDER, TEMPLATE_VARIABLES } from '../constants';
import { cn, formatRelative, normalizeArabic, truncate } from '../utils';

interface FormState {
  id: string | null;
  name: string;
  category: CategoryId;
  subject: string;
  body: string;
}

const EMPTY_FORM: FormState = { id: null, name: '', category: 'docs', subject: '', body: '' };

export function TemplatesPage() {
  const { templates, setTemplates, toast } = useApp();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [filter, setFilter] = useState<'all' | CategoryId>('all');
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const filtered = useMemo(() => {
    const q = normalizeArabic(search.trim());
    return templates.filter((t) => {
      if (filter !== 'all' && t.category !== filter) return false;
      if (!q) return true;
      return normalizeArabic(`${t.name} ${t.subject} ${t.body}`).includes(q);
    });
  }, [templates, filter, search]);

  const selectTemplate = (t: Template) => {
    setForm({ id: t.id, name: t.name, category: t.category, subject: t.subject, body: t.body });
  };

  const startNew = () => {
    setForm({ ...EMPTY_FORM, category: filter === 'all' ? 'docs' : filter });
  };

  const save = async () => {
    if (!form.name.trim()) {
      toast('اسم النموذج مطلوب.', 'warning');
      return;
    }
    if (!form.body.trim()) {
      toast('نص النموذج مطلوب.', 'warning');
      return;
    }
    setSaving(true);
    try {
      if (form.id) {
        const res = await api.updateTemplate(form.id, {
          name: form.name.trim(),
          category: form.category,
          subject: form.subject.trim(),
          body: form.body,
        });
        setTemplates((prev) => prev.map((t) => (t.id === res.template.id ? res.template : t)));
        toast('حُدّث النموذج بنجاح.', 'success');
      } else {
        const res = await api.createTemplate({
          name: form.name.trim(),
          category: form.category,
          subject: form.subject.trim(),
          body: form.body,
        });
        setTemplates((prev) => [...prev, res.template]);
        setForm({ id: res.template.id, name: res.template.name, category: res.template.category, subject: res.template.subject, body: res.template.body });
        toast('أُنشئ النموذج الجديد.', 'success');
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حفظ النموذج.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (t: Template) => {
    if (!window.confirm(`هل تريد حذف النموذج «${t.name}» نهائيًا؟`)) return;
    setDeletingId(t.id);
    try {
      await api.deleteTemplate(t.id);
      setTemplates((prev) => prev.filter((x) => x.id !== t.id));
      if (form.id === t.id) setForm(EMPTY_FORM);
      toast('حُذف النموذج.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حذف النموذج.', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const insertVariable = (token: string) => {
    const el = bodyRef.current;
    if (!el) {
      setForm((f) => ({ ...f, body: `${f.body}${f.body ? ' ' : ''}${token}` }));
      return;
    }
    const start = el.selectionStart ?? form.body.length;
    const end = el.selectionEnd ?? form.body.length;
    const next = `${form.body.slice(0, start)}${token}${form.body.slice(end)}`;
    setForm((f) => ({ ...f, body: next }));
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + token.length;
      try {
        el.setSelectionRange(pos, pos);
      } catch {
        // ignore
      }
    });
  };

  const copyToken = async (token: string) => {
    try {
      await navigator.clipboard.writeText(token);
      toast(`نُسخ المتغير ${token}.`, 'success');
    } catch {
      toast('تعذر النسخ إلى الحافظة.', 'warning');
    }
  };

  const selectBodyAll = () => {
    const el = bodyRef.current;
    if (!el) return;
    el.focus();
    el.select();
  };

  const copyBody = async () => {
    const el = bodyRef.current;
    const value = form.body;
    const selected =
      el && el.selectionStart !== el.selectionEnd ? value.slice(el.selectionStart ?? 0, el.selectionEnd ?? value.length) : value;
    if (!selected) {
      toast('لا يوجد نص لنسخه.', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(selected);
      toast(el && el.selectionStart !== el.selectionEnd ? 'تم نسخ النص المحدد.' : 'تم نسخ نص القالب بالكامل.', 'success');
    } catch {
      toast('تعذر النسخ إلى الحافظة.', 'warning');
    }
  };

  const cutBody = async () => {
    const el = bodyRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    if (start === end) {
      toast('حدّد جزءًا من النص أولًا لتنفيذ القص.', 'warning');
      return;
    }
    const selected = form.body.slice(start, end);
    try {
      await navigator.clipboard.writeText(selected);
    } catch {
      toast('تعذر القص لأن الوصول إلى الحافظة غير متاح.', 'warning');
      return;
    }
    const next = form.body.slice(0, start) + form.body.slice(end);
    setForm((f) => ({ ...f, body: next }));
    requestAnimationFrame(() => {
      el.focus();
      try {
        el.setSelectionRange(start, start);
      } catch {
        // ignore
      }
    });
    toast('تم قص النص المحدد.', 'success');
  };

  const countByCat = (c: CategoryId) => templates.filter((t) => t.category === c).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">مكتبة الردود الجاهزة</span>
          <h1>القوالب</h1>
          <p className="page-sub">{templates.length} قالب · استعملها عند صياغة الردود لتسريع الإنجاز مع الحفاظ على أسلوب المكتب</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-primary" onClick={startNew}>
            <FilePlus2 size={17} /> قالب جديد
          </button>
        </div>
      </header>

      <div className="templates-layout">
        <section className="tpl-list-panel card">
          <div className="tpl-list-head">
            <div className="search-box search-box-sm">
              <Search size={15} />
              <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث في القوالب…" />
            </div>
            <div className="filter-row">
              <button type="button" className={cn('chip', filter === 'all' && 'active')} onClick={() => setFilter('all')}>
                الكل ({templates.length})
              </button>
              {CATEGORY_ORDER.map((c) => (
                <button key={c} type="button" className={cn('chip', filter === c && 'active')} onClick={() => setFilter(c)}>
                  {CATEGORY_LABELS[c]} ({countByCat(c)})
                </button>
              ))}
            </div>
          </div>
          {filtered.length === 0 ? (
            <div className="empty-state">
              <FileText size={28} />
              <h3>لا توجد قوالب</h3>
              <p>أنشئ قالبًا جديدًا أو غيّر الفلتر.</p>
            </div>
          ) : (
            <ul className="tpl-list">
              {filtered.map((t) => (
                <li key={t.id}>
                  <button
                    type="button"
                    className={cn('tpl-item', form.id === t.id && 'active')}
                    onClick={() => selectTemplate(t)}
                  >
                    <div className="tpl-item-top">
                      <strong>{t.name}</strong>
                      <span className={`tag tag-cat-${t.category}`}>{CATEGORY_LABELS[t.category]}</span>
                    </div>
                    <span className="tpl-subject">{t.subject || 'بدون موضوع محدد'}</span>
                    <p>{truncate(t.body.replace(/\s+/g, ' '), 90)}</p>
                    <div className="tpl-item-foot">
                      <span>{t.updatedAt || t.createdAt ? `آخر تعديل ${formatRelative(t.updatedAt || t.createdAt)}` : ''}</span>
                      <span
                        role="button"
                        tabIndex={0}
                        className="tpl-delete"
                        title="حذف القالب"
                        onClick={(e) => {
                          e.stopPropagation();
                          void remove(t);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            void remove(t);
                          }
                        }}
                      >
                        {deletingId === t.id ? <Loader2 size={14} className="spin" /> : <Trash2 size={14} />}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="tpl-editor-panel card">
          <div className="tpl-editor-head">
            <div>
              <span className="eyebrow">{form.id ? 'تعديل قالب' : 'إنشاء قالب'}</span>
              <h2>{form.id ? 'تحديث بيانات القالب' : 'قالب رد جديد'}</h2>
            </div>
            {form.id && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  const original = templates.find((t) => t.id === form.id);
                  if (original) setForm({ id: original.id, name: original.name, category: original.category, subject: original.subject, body: original.body });
                  toast('أُعيدت القيم المحفوظة.', 'info');
                }}
              >
                استرجاع
              </button>
            )}
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="tpl-name">اسم القالب</label>
              <input
                id="tpl-name"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="مثال: إشعار باستلام طلب الوثائق"
              />
            </div>
            <div className="field field-narrow">
              <label htmlFor="tpl-category">التصنيف</label>
              <select id="tpl-category" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as CategoryId }))}>
                {CATEGORY_ORDER.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <label htmlFor="tpl-subject">موضوع الرد</label>
            <input
              id="tpl-subject"
              value={form.subject}
              onChange={(e) => setForm((f) => ({ ...f, subject: e.target.value }))}
              placeholder="رد: {{subject}} — الملف {{claim_number}}"
            />
          </div>

          <div className="field">
            <div className="tpl-body-head">
              <label htmlFor="tpl-body">نص القالب</label>
              <div className="tpl-body-tools">
                <button type="button" className="btn btn-ghost btn-sm" onClick={selectBodyAll} title="تحديد كل نص القالب">
                  <TextSelect size={14} /> تحديد الكل
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void copyBody()} title="نسخ النص المحدد أو النص كاملًا">
                  <Copy size={14} /> نسخ
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => void cutBody()} title="قص النص المحدد">
                  <Scissors size={14} /> قص
                </button>
              </div>
            </div>
            <textarea
              id="tpl-body"
              ref={bodyRef}
              rows={12}
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              placeholder={'السيد(ة) {{sender_name}} المحترم(ة)،\nتحية طيبة وبعد،\n\nإشارة إلى رسالتكم بخصوص الملف رقم {{claim_number}}…\n\nوتفضلوا بقبول فائق الاحترام،\n{{signature}}'}
            />
            <p className="field-hint">تحديد الكل/نسخ/قص تعمل داخل نص القالب. يمكنك أيضًا استخدام اختصارات لوحة المفاتيح المعتادة.</p>
          </div>

          <div className="vars-box">
            <div className="vars-head">
              <Variable size={15} /> المتغيرات المتاحة (اضغط للإدراج في نهاية مؤشر الكتابة)
            </div>
            <div className="vars-list">
              {TEMPLATE_VARIABLES.map((v) => (
                <span key={v.token} className="var-chip" title={v.desc}>
                  <button type="button" onClick={() => insertVariable(v.token)} dir="ltr">
                    {v.token}
                  </button>
                  <button type="button" className="var-copy" onClick={() => void copyToken(v.token)} title="نسخ المتغير">
                    <Copy size={11} />
                  </button>
                  <em>{v.desc}</em>
                </span>
              ))}
            </div>
          </div>

          <div className="tpl-editor-actions">
            <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 size={16} className="spin" /> : form.id ? <Save size={16} /> : <Check size={16} />}
              {saving ? 'جارٍ الحفظ…' : form.id ? 'حفظ التعديلات' : 'إنشاء القالب'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={startNew}>
              تفريغ النموذج
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
