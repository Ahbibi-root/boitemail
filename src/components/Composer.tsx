import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive as ArchiveIcon,
  CheckCircle2,
  Copy,
  Languages,
  Loader2,
  Mail,
  Paperclip,
  PenLine,
  RefreshCw,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { Email, SendResult, ToneId } from '../types';
import { api } from '../api';
import { useApp } from '../AppContext';
import { CATEGORY_LABELS, CATEGORY_ORDER, TONE_LABELS, TONE_ORDER } from '../constants';
import { cn, formatTime, suggestTemplatesForEmail } from '../utils';

interface Props {
  email: Email;
  onClose: () => void;
  initialTemplateId?: string | null;
}

export function Composer({ email, onClose, initialTemplateId = null }: Props) {
  const { settings, templates, setEmails, setArchive, toast, refresh } = useApp();
  const mailboxes = settings.mailboxes || [];
  const isDemoEmail = email.source === 'demo' || email.mailboxId === 'demo' || String(email.from?.email || '').endsWith('.example');

  const [tone, setTone] = useState<ToneId>(settings.preferences?.defaultTone || 'formal');
  const [language, setLanguage] = useState<'fr' | 'ar'>('fr');
  const [templateId, setTemplateId] = useState<string>(initialTemplateId || '');
  const [instructions, setInstructions] = useState('');
  const [to, setTo] = useState(email.from?.email || '');
  const [subject, setSubject] = useState(`رد: ${email.subject || ''}`);
  const [body, setBody] = useState('');
  const [mailboxId, setMailboxId] = useState(() => {
    if (isDemoEmail) return 'demo';
    if (email.mailboxId && mailboxes.some((m) => m.id === email.mailboxId)) return email.mailboxId;
    return mailboxes[0]?.id || '';
  });
  const [drafting, setDrafting] = useState(false);
  const [draftSource, setDraftSource] = useState<string>('');
  const [draftWarning, setDraftWarning] = useState<string>('');
  const [confirmed, setConfirmed] = useState(false);
  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [sendError, setSendError] = useState('');
  const [sendResult, setSendResult] = useState<SendResult | null>(null);
  const [attachments, setAttachments] = useState<{ name: string; contentType: string; contentBase64: string; size: number }[]>([]);
  const autoRef = useRef(false);

  const detectDir = (text: string) => /[؀-ۿ]/.test(text) ? 'rtl' : 'ltr';
  const bodyDir = detectDir(body || subject);
  const subjectDir = detectDir(subject);

  const suggestions = useMemo(() => suggestTemplatesForEmail(email, templates, 5), [email, templates]);
  const selectedTemplate = useMemo(() => templates.find((t) => t.id === templateId) || null, [templates, templateId]);
  const validTo = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());

  useEffect(() => {
    if (initialTemplateId || templateId) return;
    if (suggestions[0]?.template.id) {
      setTemplateId(suggestions[0].template.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestions, initialTemplateId]);

  const generate = useCallback(
    async (opts: { quiet?: boolean; language?: 'fr' | 'ar' } = {}) => {
      const targetLanguage = opts.language || language;
      setDrafting(true);
      setDraftWarning('');
      try {
        const res = await api.draftEmail(email.id, {
          tone,
          instructions,
          templateId: templateId || null,
          language: targetLanguage,
        });
        setSubject(res.subject || `رد: ${email.subject || ''}`);
        setBody(res.body || '');
        setDraftSource(res.source || 'local');
        setDraftWarning(res.warning || '');
        setConfirmed(false);
        if (!opts.quiet) toast('تم توليد مسودة الرد. راجعها وعدّلها قبل التأكيد النهائي.', 'success');
      } catch (err) {
        if (!opts.quiet) toast(err instanceof Error ? err.message : 'تعذرت صياغة الرد.', 'error');
      } finally {
        setDrafting(false);
      }
    },
    [email, tone, instructions, templateId, language, toast],
  );

  const changeLanguage = useCallback(
    (lang: 'fr' | 'ar') => {
      if (lang === language || drafting) return;
      setLanguage(lang);
      void generate({ language: lang });
    },
    [language, drafting, generate],
  );

  useEffect(() => {
    if (autoRef.current) return;
    autoRef.current = true;
    void generate({ quiet: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !sending) onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose, sending]);

  const saveDraftToArchive = async () => {
    if (!subject.trim() || body.trim().length < 10) {
      toast('أكمل الموضوع ونص الرد قبل الحفظ في الأرشيف.', 'warning');
      return;
    }
    setSavingDraft(true);
    try {
      const res = await api.createArchive({
        emailId: email.id,
        to: to.trim(),
        subject: subject.trim(),
        body: body.trim(),
        category: email.category,
        kind: 'draft',
        mailboxId: mailboxId || null,
      });
      setArchive((prev) => [res.item, ...prev]);
      toast('حُفظت المسودة في الأرشيف.', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'تعذر حفظ المسودة.', 'error');
    } finally {
      setSavingDraft(false);
    }
  };

  const addAttachments = async (files: FileList | null) => {
    if (!files || !files.length) return;
    const next: { name: string; contentType: string; contentBase64: string; size: number }[] = [];
    for (const file of Array.from(files).slice(0, 10)) {
      if (file.size > 25 * 1024 * 1024) { toast(`الملف "${file.name}" يتجاوز 25MB.`, 'warning'); continue; }
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const r = String(reader.result || '');
          resolve(r.includes(',') ? r.split(',')[1] : r);
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      next.push({ name: file.name, contentType: file.type || 'application/octet-stream', contentBase64, size: file.size });
    }
    setAttachments((prev) => [...prev, ...next].slice(0, 10));
    setConfirmed(false);
  };

  const removeAttachment = (idx: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== idx));
    setConfirmed(false);
  };

  const formatBytes = (n: number) => n < 1024 ? n + ' B' : n < 1024*1024 ? (n/1024).toFixed(1)+' KB' : (n/(1024*1024)).toFixed(1)+' MB';

  const send = async () => {
    setSendError('');
    if (!validTo) {
      setSendError('عنوان المستلم غير صالح. صحّحه ثم أعد المحاولة.');
      return;
    }
    if (!subject.trim()) {
      setSendError('موضوع الرسالة مطلوب.');
      return;
    }
    if (body.trim().length < 10) {
      setSendError('نص الرد قصير جدًا.');
      return;
    }
    if (!isDemoEmail && !mailboxId) {
      setSendError('اختر علبة Gmail التي سيُرسل منها الرد.');
      return;
    }
    if (!confirmed) {
      setSendError('يجب تأكيد الإرسال يدويًا بعد المراجعة النهائية.');
      return;
    }
    setSending(true);
    try {
      const res = await api.sendEmail(email.id, {
        to: to.trim(),
        subject: subject.trim(),
        body,
        mailboxId: isDemoEmail ? undefined : mailboxId,
        confirmed: true,
        attachments: attachments.map(({ name, contentType, contentBase64 }) => ({ name, contentType, contentBase64 })),
      });
      setSendResult(res);
      setEmails((prev) => prev.map((e) => (e.id === res.email.id ? res.email : e)));
      setArchive((prev) => [res.archiveItem, ...prev.filter((a) => a.id !== res.archiveItem.id)]);
      toast(res.message, 'success');
      void refresh({ silent: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر إرسال الرد.';
      setSendError(message);
      toast(message, 'error');
    } finally {
      setSending(false);
    }
  };

  const copyBody = async () => {
    try {
      await navigator.clipboard.writeText(`الموضوع: ${subject}\n\n${body}`);
      toast('نُسخ الرد إلى الحافظة.', 'success');
    } catch {
      toast('تعذر النسخ إلى الحافظة.', 'warning');
    }
  };

  return createPortal(
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !sending) onClose();
      }}
    >
      <div className="composer-modal" role="dialog" aria-modal="true" aria-label="صياغة الرد">
        <header className="composer-head">
          <div className="composer-head-title">
            <span className="att-icon">
              <PenLine size={19} />
            </span>
            <div>
              <h2>صياغة الرد على الرسالة</h2>
              <p>
                {email.from?.name || email.from?.email} {email.company ? `— ${email.company}` : ''} · {CATEGORY_LABELS[email.category]}
              </p>
            </div>
          </div>
          <button type="button" className="icon-btn close" onClick={onClose} disabled={sending} aria-label="إغلاق">
            <X size={20} />
          </button>
        </header>

        {sendResult ? (
          <div className="composer-success">
            <CheckCircle2 size={46} className="success-mark" />
            <h3>{sendResult.delivery === 'smtp' ? 'أُرسل الرد بنجاح عبر Gmail' : 'حُفظ الرد في الأرشيف (وضع تجريبي)'}</h3>
            <p>{sendResult.message}</p>
            <div className="composer-success-meta">
              <span>
                <strong>إلى:</strong> {sendResult.archiveItem.to}
              </span>
              <span>
                <strong>الموضوع:</strong> {sendResult.archiveItem.subject}
              </span>
              <span>
                <strong>الوقت:</strong> {formatTime(sendResult.archiveItem.createdAt)}
              </span>
            </div>
            <div className="composer-success-actions">
              <button type="button" className="btn btn-ghost" onClick={() => void copyBody()}>
                <Copy size={16} /> نسخ الرد
              </button>
              <button type="button" className="btn btn-primary" onClick={onClose}>
                إغلاق
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="composer-body">
              <aside className="composer-controls">
                <div className="field">
                  <label><Languages size={14} /> لغة الرد المقترح</label>
                  <div className="lang-switch" role="group" aria-label="لغة الرد المقترح">
                    <button
                      type="button"
                      className={cn('lang-btn', language === 'fr' && 'active')}
                      onClick={() => changeLanguage('fr')}
                      disabled={drafting || sending}
                      aria-pressed={language === 'fr'}
                      title="اقتراح الرد بالفرنسية"
                    >
                      Français
                    </button>
                    <button
                      type="button"
                      className={cn('lang-btn', language === 'ar' && 'active')}
                      onClick={() => changeLanguage('ar')}
                      disabled={drafting || sending}
                      aria-pressed={language === 'ar'}
                      title="اقتراح الرد بالعربية"
                    >
                      العربية
                    </button>
                  </div>
                  <p className="field-hint">
                    {language === 'fr' ? 'الرد بالفرنسية (Français) — تبديل اللغة يعيد توليد المسودة.' : 'الرد بالعربية — تبديل اللغة يعيد توليد المسودة.'}
                  </p>
                </div>

                <div className="field">
                  <label htmlFor="cmp-tone">نبرة الصياغة</label>
                  <select id="cmp-tone" value={tone} onChange={(e) => setTone(e.target.value as ToneId)}>
                    {TONE_ORDER.map((t) => (
                      <option key={t} value={t}>
                        {TONE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="cmp-template">قالب مرجعي (اختياري)</label>
                  {suggestions.length > 0 && !initialTemplateId && (
                    <div className="suggestion-row" aria-label="قوالب مقترحة">
                      <span className="suggestion-label"><Sparkles size={13} /> اقتراح:</span>
                      {suggestions.slice(0, 3).map((s) => (
                        <button
                          key={s.template.id}
                          type="button"
                          className={cn('suggestion-chip', templateId === s.template.id && 'active')}
                          onClick={() => setTemplateId(s.template.id)}
                          title={s.reason}
                        >
                          {s.template.name}
                        </button>
                      ))}
                    </div>
                  )}
                  <select id="cmp-template" value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                    <option value="">بدون قالب — صياغة حرة</option>
                    {CATEGORY_ORDER.map((cat) => {
                      const group = templates.filter((t) => t.category === cat);
                      if (group.length === 0) return null;
                      return (
                        <optgroup key={cat} label={CATEGORY_LABELS[cat]}>
                          {group.map((t) => (
                            <option key={t.id} value={t.id}>
                              {suggestions.some((s) => s.template.id === t.id) ? '★ ' : ''}{t.name}
                            </option>
                          ))}
                        </optgroup>
                      );
                    })}
                    {templates.filter((t) => !CATEGORY_ORDER.includes(t.category as any)).length > 0 && (
                      <optgroup label="أخرى">
                        {templates.filter((t) => !CATEGORY_ORDER.includes(t.category as any)).map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </optgroup>
                    )}
                  </select>
                  {selectedTemplate && <p className="field-hint">سيُستأنس ببنية القالب «{selectedTemplate.name}» مع تكييفه على مضمون الرسالة.</p>}
                </div>

                <div className="field">
                  <label htmlFor="cmp-instructions">تعليمات إضافية للمحرك</label>
                  <textarea
                    id="cmp-instructions"
                    rows={4}
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="مثال: أطلب الوثائق خلال 48 ساعة، وأشير إلى أن الملف في طور التسوية…"
                  />
                </div>

                <button type="button" className="btn btn-soft btn-block" onClick={() => void generate()} disabled={drafting || sending}>
                  {drafting ? <Loader2 className="spin" size={17} /> : <RefreshCw size={16} />}
                  {drafting ? 'جارٍ الصياغة…' : 'إعادة الصياغة'}
                </button>

                <div className="composer-source">
                  <Sparkles size={14} />
                  <span>
                    {draftSource === 'ai'
                      ? `صياغة بالذكاء الاصطناعي (${settings.ai.activeProvider})`
                      : draftSource === 'local'
                        ? 'صياغة بالمحرك المحلي'
                        : 'بانتظار الصياغة'}
                  </span>
                </div>
                {draftWarning && (
                  <p className="composer-warning">
                    <AlertTriangle size={14} /> {draftWarning}
                  </p>
                )}

                <div className="composer-recipient-box">
                  <div className="field">
                    <label htmlFor="cmp-to">إلى (المستلم)</label>
                    <input id="cmp-to" dir="ltr" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@company.com" />
                  </div>
                  {isDemoEmail ? (
                    <p className="field-hint demo-hint">
                      <Mail size={14} /> رسالة تجريبية: لن يُرسل بريد فعلي، وسيُحفظ الرد في الأرشيف.
                    </p>
                  ) : (
                    <div className="field">
                      <label htmlFor="cmp-mailbox">الإرسال من علبة Gmail</label>
                      <select id="cmp-mailbox" value={mailboxId} onChange={(e) => setMailboxId(e.target.value)}>
                        {mailboxes.length === 0 && <option value="">لا توجد علبة مضافة</option>}
                        {mailboxes.map((mb) => (
                          <option key={mb.id} value={mb.id}>
                            {mb.displayName ? `${mb.displayName} — ` : ''}
                            {mb.email}
                          </option>
                        ))}
                      </select>
                      <p className="field-hint">يُرسل الرد من نفس علبة البريد التي وصلت إليها الرسالة (أو التي تختارها).</p>
                    </div>
                  )}
                </div>
              </aside>

              <section className="composer-editor">
                <div className="field">
                  <label htmlFor="cmp-subject">موضوع الرد</label>
                  <input id="cmp-subject" value={subject} onChange={(e) => { setSubject(e.target.value); setConfirmed(false); }} />
                </div>
                <div className="field composer-body-field">
                  <div className="composer-body-head">
                    <label htmlFor="cmp-body">نص الرد</label>
                    <span>{body.length} حرف</span>
                  </div>
                  <div className="composer-textarea-wrap">
                    {drafting && (
                      <div className="composer-loading">
                        <Loader2 className="spin" size={22} />
                        <span>جارٍ صياغة الرد…</span>
                      </div>
                    )}
                    <textarea
                      id="cmp-body"
                      dir={bodyDir}
                      style={{ textAlign: bodyDir === 'rtl' ? 'right' : 'left' }}
                      value={body}
                      onChange={(e) => {
                        setBody(e.target.value);
                        setConfirmed(false);
                      }}
                      rows={14}
                      placeholder="سيظهر نص الرد المقترح هنا، ويمكنك تعديله بحرية قبل الإرسال."
                    />
                  </div>
                </div>

                <div className="field composer-attachments">
                  <div className="composer-body-head">
                    <label>مرفقات الرد (اختياري)</label>
                    <label className="btn btn-soft btn-sm" style={{ cursor: 'pointer' }}>
                      <Paperclip size={14} /> إضافة وثائق
                      <input type="file" multiple style={{ display: 'none' }} onChange={(e) => { void addAttachments(e.target.files); e.currentTarget.value=''; }} />
                    </label>
                  </div>
                  {attachments.length > 0 ? (
                    <div className="reply-attachments-list">
                      {attachments.map((a, idx) => (
                        <div key={idx} className="reply-attachment-chip">
                          <Paperclip size={13} />
                          <span className="reply-attachment-name">{a.name}</span>
                          <span className="reply-attachment-size">{formatBytes(a.size)}</span>
                          <button type="button" className="icon-btn mini danger" onClick={() => removeAttachment(idx)} aria-label="إزالة المرفق"><Trash2 size={13} /></button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="field-hint">يمكنك إرفاق وثائق (PDF/صور/Word…) مع الرد قبل الإرسال.</p>
                  )}
                </div>
              </section>
            </div>

            <footer className="composer-foot">
              <div className="composer-confirm">
                <label className={cn('confirm-check', confirmed && 'checked')}>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                    disabled={sending || drafting || !body.trim()}
                  />
                  <span>
                    راجعتُ المستلم والموضوع ونص الرد، وأؤكد <strong>الإرسال النهائي</strong>
                    {isDemoEmail ? ' (تجريبي إلى الأرشيف)' : ' عبر Gmail'}.
                  </span>
                </label>
                {sendError && (
                  <p className="form-error" role="alert">
                    <AlertTriangle size={14} /> {sendError}
                  </p>
                )}
              </div>
              <div className="composer-foot-actions">
                <button type="button" className="btn btn-ghost" onClick={() => void saveDraftToArchive()} disabled={savingDraft || sending}>
                  {savingDraft ? <Loader2 className="spin" size={16} /> : <ArchiveIcon size={16} />}
                  حفظ كمسودة
                </button>
                <button type="button" className="btn btn-ghost" onClick={onClose} disabled={sending}>
                  إلغاء
                </button>
                <button
                  type="button"
                  className={cn('btn', isDemoEmail ? 'btn-primary' : 'btn-gold')}
                  onClick={() => void send()}
                  disabled={!confirmed || sending || drafting || !body.trim()}
                >
                  {sending ? <Loader2 className="spin" size={17} /> : <Send size={17} />}
                  {sending ? 'جارٍ الإرسال…' : isDemoEmail ? 'تأكيد وحفظ الرد' : 'إرسال الرد عبر Gmail'}
                </button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
