import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import * as XLSX from 'xlsx';
import type { Attachment, Email } from '../types';
import { api } from '../api';
import { useApp } from '../AppContext';
import { attachmentKind, cn, formatBytes } from '../utils';
import { configurePdfWorker, extractTextFromBuffer, pdfOpenParams } from '../lib/extractText';

interface Props {
  email: Email;
  attachment: Attachment;
  onClose: () => void;
}

const MAX_PDF_PAGES = 8;

export function AttachmentModal({ email, attachment, onClose }: Props) {
  const { emails, setEmails, toast } = useApp();
  const liveAtt = useMemo(() => {
    const em = emails.find((e) => e.id === email.id);
    return em?.attachments.find((a) => a.id === attachment.id) || attachment;
  }, [emails, email.id, attachment]);

  const kind = attachmentKind(liveAtt.contentType, liveAtt.filename);
  const [buffer, setBuffer] = useState<ArrayBuffer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [pdfPageCount, setPdfPageCount] = useState(0);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [imageUrl, setImageUrl] = useState('');
  const [plainText, setPlainText] = useState('');
  const [sheetHtml, setSheetHtml] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');

  const renderGenRef = useRef(0);
  const extractedRef = useRef('');
  const autoSummaryTriedRef = useRef(false);
  const attRef = useRef(liveAtt);
  attRef.current = liveAtt;

  const updateAttachment = useCallback(
    (updated: Attachment) => {
      setEmails((prev) =>
        prev.map((e) =>
          e.id !== email.id
            ? e
            : { ...e, attachments: e.attachments.map((a) => (a.id === updated.id ? updated : a)) },
        ),
      );
    },
    [email.id, setEmails],
  );

  const summarize = useCallback(
    async (force: boolean) => {
      const text = extractedRef.current.trim();
      if (!force && !text) return;
      setSummarizing(true);
      setSummaryError('');
      try {
        const res = await api.summarizeAttachment(email.id, liveAtt.id, { text: text.slice(0, 18000), force });
        updateAttachment(res.attachment);
        if (res.warning) setSummaryError(res.warning);
      } catch (err) {
        setSummaryError(err instanceof Error ? err.message : 'تعذر تلخيص المرفق.');
      } finally {
        setSummarizing(false);
      }
    },
    [email.id, liveAtt.id, updateAttachment],
  );

  /* ------------------------------ Load content ---------------------------- */

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    setPdfDoc(null);
    setPdfPages([]);
    setPdfPageCount(0);
    setPlainText('');
    setSheetHtml('');
    extractedRef.current = '';
    autoSummaryTriedRef.current = false;

    (async () => {
      try {
        const res = await fetch(api.attachmentUrl(email.id, liveAtt.id), { credentials: 'same-origin' });
        if (!res.ok) {
          let message = `تعذر جلب المرفق (${res.status}).`;
          try {
            const data = (await res.json()) as { error?: string };
            if (data?.error) message = data.error;
          } catch {
            // keep default message
          }
          throw new Error(message);
        }
        const ab = await res.arrayBuffer();
        if (cancelled) return;
        setBuffer(ab);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'تعذر جلب المرفق.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [email.id, liveAtt.id]);

  /* ------------------------------ Prepare view ---------------------------- */

  useEffect(() => {
    if (!buffer) return;
    let cancelled = false;
    let objectUrl = '';
    let loadedPdf: any = null;

    (async () => {
      if (kind === 'image') {
        const blob = new Blob([buffer], { type: liveAtt.contentType || 'image/png' });
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setImageUrl(objectUrl);
      } else if (kind === 'pdf') {
        configurePdfWorker();
        try {
          const doc = await pdfjsLib.getDocument(pdfOpenParams(buffer)).promise;
          if (cancelled) {
            void doc.destroy();
            return;
          }
          loadedPdf = doc;
          setPdfDoc(doc);
          setPdfPageCount(doc.numPages);
        } catch (err) {
          if (!cancelled) setLoadError(err instanceof Error ? `تعذر فتح ملف PDF: ${err.message}` : 'تعذر فتح ملف PDF.');
        }
      } else if (kind === 'sheet') {
        try {
          const wb = XLSX.read(buffer, { type: 'array' });
          const first = wb.Sheets[wb.SheetNames[0]];
          const html = first ? XLSX.utils.sheet_to_html(first) : '';
          if (!cancelled) setSheetHtml(html);
        } catch {
          if (!cancelled) setSheetHtml('');
        }
      }

      // Text extraction for the summary (all supported kinds).
      setExtracting(true);
      try {
        const text = await extractTextFromBuffer(liveAtt.filename, liveAtt.contentType, buffer);
        if (!cancelled) {
          extractedRef.current = text;
          if (kind === 'doc' || kind === 'text' || kind === 'other') setPlainText(text);
        }
      } catch {
        if (!cancelled) extractedRef.current = '';
      } finally {
        if (!cancelled) setExtracting(false);
      }
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      if (loadedPdf) {
        try {
          void loadedPdf.destroy();
        } catch {
          // ignore
        }
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buffer]);

  /* ------------------------------ Render PDF ------------------------------ */

  const renderPdf = useCallback(async (doc: any, z: number) => {
    if (!doc) return;
    const gen = ++renderGenRef.current;
    setPdfBusy(true);
    try {
      const count = Math.min(doc.numPages, MAX_PDF_PAGES);
      const out: string[] = [];
      for (let i = 1; i <= count; i += 1) {
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const targetCssWidth = Math.min(1200, Math.max(520, 820 * z));
        const dpr = Math.min(2, window.devicePixelRatio || 1.5);
        const viewport = page.getViewport({ scale: (targetCssWidth / base.width) * dpr });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        await page.render({ canvasContext: ctx, viewport } as any).promise;
        if (gen !== renderGenRef.current) return;
        out.push(canvas.toDataURL('image/jpeg', 0.88));
      }
      if (gen !== renderGenRef.current) return;
      setPdfPages(out);
    } catch {
      if (gen === renderGenRef.current) setPdfPages([]);
    } finally {
      if (gen === renderGenRef.current) setPdfBusy(false);
    }
  }, []);

  useEffect(() => {
    if (kind !== 'pdf' || !pdfDoc) return;
    void renderPdf(pdfDoc, zoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, pdfDoc, zoom]);

  useEffect(() => {
    return () => {
      renderGenRef.current += 1;
    };
  }, []);

  /* --------------------------- Auto summarization ------------------------- */

  useEffect(() => {
    if (loading || extracting || autoSummaryTriedRef.current) return;
    if (!buffer) return;
    if (liveAtt.summary) return;
    if (summarizing) return;
    const text = extractedRef.current.trim();
    if (text.length < 20) return;
    autoSummaryTriedRef.current = true;
    void summarize(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, extracting, buffer, liveAtt.summary, summarizing]);

  /* ------------------------------- Overlay UX ----------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose]);

  const sourceLabel =
    liveAtt.summarySource === 'ai'
      ? `ملخص بالذكاء الاصطناعي${liveAtt.summaryProvider ? ` (${liveAtt.summaryProvider})` : ''}`
      : liveAtt.summarySource === 'local'
        ? 'ملخص بالمحرك المحلي'
        : liveAtt.summarySource === 'manual'
          ? 'ملخص يدوي'
          : '';

  const canZoom = kind === 'pdf' || kind === 'image';
  const extracted = extractedRef.current.trim();

  return createPortal(
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="att-modal" role="dialog" aria-modal="true" aria-label={`معاينة ${liveAtt.filename}`}>
        <header className="att-modal-head">
          <div className="att-title">
            <span className="att-icon">
              {kind === 'image' ? <ImageIcon size={19} /> : kind === 'sheet' ? <FileSpreadsheet size={19} /> : <FileText size={19} />}
            </span>
            <div className="att-title-text">
              <strong title={liveAtt.filename}>{liveAtt.filename}</strong>
              <span>
                {formatBytes(liveAtt.size)} · {liveAtt.contentType || 'ملف'}
              </span>
            </div>
          </div>
          <div className="att-actions">
            {canZoom && (
              <div className="zoom-group" role="group" aria-label="تكبير وتصغير">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))}
                  disabled={zoom <= 0.6}
                  title="تصغير"
                >
                  <ZoomOut size={18} />
                </button>
                <span className="zoom-value">{Math.round(zoom * 100)}%</span>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.2) * 10) / 10))}
                  disabled={zoom >= 2.2}
                  title="تكبير"
                >
                  <ZoomIn size={18} />
                </button>
              </div>
            )}
            <a className="btn btn-ghost btn-sm" href={api.attachmentUrl(email.id, liveAtt.id, true)} download>
              <Download size={16} />
              <span>تحميل</span>
            </a>
            <button type="button" className="icon-btn close" onClick={onClose} aria-label="إغلاق المعاينة">
              <X size={20} />
            </button>
          </div>
        </header>

        <div className="att-body">
          <section className="att-preview" aria-label="معاينة المرفق">
            {loading && (
              <div className="att-state">
                <Loader2 className="spin" size={26} />
                <span>جارٍ تحميل المرفق…</span>
              </div>
            )}
            {!loading && loadError && (
              <div className="att-state error">
                <AlertTriangle size={26} />
                <span>{loadError}</span>
              </div>
            )}
            {!loading && !loadError && kind === 'pdf' && (
              <div className="pdf-viewer">
                {pdfBusy && pdfPages.length === 0 && (
                  <div className="att-state">
                    <Loader2 className="spin" size={26} />
                    <span>جارٍ تجهيز صفحات PDF…</span>
                  </div>
                )}
                {pdfPages.map((src, i) => (
                  <figure className="pdf-page" key={i}>
                    <img src={src} alt={`${liveAtt.filename} — صفحة ${i + 1}`} draggable={false} />
                    <figcaption>
                      صفحة {i + 1} من {pdfPageCount}
                    </figcaption>
                  </figure>
                ))}
                {pdfPages.length > 0 && pdfPageCount > MAX_PDF_PAGES && (
                  <p className="att-hint">
                    تُعرض أول {MAX_PDF_PAGES} صفحات فقط للمعاينة السريعة. حمّل الملف لعرض بقية الصفحات ({pdfPageCount} صفحة).
                  </p>
                )}
                {pdfBusy && pdfPages.length > 0 && (
                  <div className="pdf-refreshing">
                    <Loader2 className="spin" size={16} /> جارٍ تحديث العرض…
                  </div>
                )}
              </div>
            )}
            {!loading && !loadError && kind === 'image' && (
              <div className="image-viewer">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={liveAtt.filename}
                    style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom <= 1 ? '100%' : 'none' }}
                  />
                ) : (
                  <Loader2 className="spin" size={24} />
                )}
              </div>
            )}
            {!loading && !loadError && kind === 'sheet' && (
              <div className="sheet-viewer">
                {sheetHtml ? (
                  <div className="sheet-table" dangerouslySetInnerHTML={{ __html: sheetHtml }} />
                ) : (
                  <div className="att-state">
                    <AlertTriangle size={24} />
                    <span>تعذر عرض جدول البيانات. يمكنك تحميل الملف وفتحه ببرنامج الجداول.</span>
                  </div>
                )}
              </div>
            )}
            {!loading && !loadError && (kind === 'doc' || kind === 'text' || kind === 'other') && (
              <div className="text-viewer">
                {plainText ? (
                  <pre>{plainText}</pre>
                ) : (
                  <div className="att-state">
                    {extracting ? (
                      <>
                        <Loader2 className="spin" size={24} />
                        <span>جارٍ استخراج النص…</span>
                      </>
                    ) : (
                      <>
                        <FileText size={24} />
                        <span>لا تتوفر معاينة مباشرة لهذا النوع من الملفات. استعمل زر «تحميل» لفتحه.</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          <aside className="att-summary" aria-label="ملخص المرفق">
            <div className="att-summary-head">
              <div>
                <span className="eyebrow">ملخص ذكي</span>
                <h3>خلاصة المرفق</h3>
              </div>
              {liveAtt.summary && (
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => void summarize(true)}
                  disabled={summarizing || (!extracted && !liveAtt.summary)}
                  title="إعادة التلخيص"
                >
                  {summarizing ? <Loader2 className="spin" size={17} /> : <RefreshCw size={16} />}
                </button>
              )}
            </div>

            {liveAtt.summary ? (
              <>
                <p className="att-summary-text">{liveAtt.summary}</p>
                {sourceLabel && (
                  <span className="att-summary-source">
                    <Sparkles size={13} /> {sourceLabel}
                  </span>
                )}
              </>
            ) : summarizing ? (
              <div className="att-summary-loading">
                <Loader2 className="spin" size={20} />
                <span>جارٍ تلخيص محتوى المرفق…</span>
              </div>
            ) : extracting ? (
              <div className="att-summary-loading">
                <Loader2 className="spin" size={20} />
                <span>جارٍ قراءة محتوى المرفق…</span>
              </div>
            ) : (
              <p className="att-summary-empty">
                {extracted || kind === 'image'
                  ? kind === 'image'
                    ? 'المرفقات من نوع صورة لا تتضمن نصًا قابلًا للتلخيص التلقائي.'
                    : 'تعذر استخراج نص كافٍ من هذا المرفق لتلخيصه.'
                  : !loading && !loadError
                    ? 'لا يمكن تلخيص هذا الملف تلقائيًا.'
                    : 'بانتظار تحميل المرفق…'}
              </p>
            )}

            {summaryError && (
              <p className="att-summary-warning">
                <AlertTriangle size={14} /> {summaryError}
              </p>
            )}

            {!liveAtt.summary && !summarizing && extracted.length >= 20 && (
              <button type="button" className="btn btn-soft btn-sm btn-block" onClick={() => void summarize(true)}>
                <Sparkles size={15} />
                تلخيص المرفق الآن
              </button>
            )}

            <div className="att-meta">
              <div>
                <span>المرسل</span>
                <strong>{email.from?.name || email.from?.email}</strong>
              </div>
              <div>
                <span>الرسالة</span>
                <strong title={email.subject}>{email.subject}</strong>
              </div>
              <div>
                <span>الحجم</span>
                <strong>{formatBytes(liveAtt.size)}</strong>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  );
}
