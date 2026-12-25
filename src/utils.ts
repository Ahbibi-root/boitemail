import type { Email, Template } from './types';

const AR_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'ماي', 'يونيو',
  'يوليوز', 'غشت', 'شتنبر', 'أكتوبر', 'نونبر', 'دجنبر',
];

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function toDate(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function formatDate(value?: string | null): string {
  const d = toDate(value);
  if (!d) return 'غير محددة';
  return `${d.getDate()} ${AR_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatDateTime(value?: string | null): string {
  const d = toDate(value);
  if (!d) return '—';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${formatDate(value)} – ${hh}:${mm}`;
}

export function formatTime(value?: string | null): string {
  const d = toDate(value);
  if (!d) return '—';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function formatRelative(value?: string | null): string {
  const d = toDate(value);
  if (!d) return '—';
  const diff = Date.now() - d.getTime();
  const abs = Math.abs(diff);
  const min = Math.round(abs / 60000);
  if (min < 1) return 'الآن';
  if (min < 60) return diff >= 0 ? `منذ ${min} د` : `بعد ${min} د`;
  const hours = Math.round(min / 60);
  if (hours < 24) return diff >= 0 ? `منذ ${hours} س` : `بعد ${hours} س`;
  const days = Math.round(hours / 24);
  if (days < 30) return diff >= 0 ? `منذ ${days} يوم` : `بعد ${days} يوم`;
  return formatDate(value);
}

export function startOfLocalDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function deadlineDayDiff(deadline?: string | null, now: Date = new Date()): number | null {
  const d = toDate(deadline);
  if (!d) return null;
  return Math.round((startOfLocalDay(d) - startOfLocalDay(now)) / 86400000);
}

export function deadlineDateKey(deadline?: string | null): string {
  const d = toDate(deadline);
  if (!d) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function notificationKey(email: Pick<Email, 'id' | 'deadline'>): string {
  return `${email.id}:${deadlineDateKey(email.deadline)}`;
}

export function deadlineLabel(deadline?: string | null): string {
  const diff = deadlineDayDiff(deadline);
  if (diff === null) return 'بدون مهلة';
  if (diff === 0) return 'المهلة اليوم';
  if (diff === 1) return 'المهلة غدًا';
  if (diff === 2) return 'المهلة بعد غدٍ';
  if (diff < 0) return `متأخرة ${Math.abs(diff)} يوم`;
  return `بعد ${diff} أيام`;
}

export function deadlineTone(deadline?: string | null): 'overdue' | 'today' | 'soon' | 'later' | 'none' {
  const diff = deadlineDayDiff(deadline);
  if (diff === null) return 'none';
  if (diff < 0) return 'overdue';
  if (diff === 0) return 'today';
  if (diff <= 2) return 'soon';
  return 'later';
}

export function toDateInputValue(value?: string | null): string {
  const d = toDate(value);
  if (!d) return '';
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

export function formatBytes(bytes: number): string {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} بايت`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} ك.ب`;
  return `${(n / (1024 * 1024)).toFixed(1)} م.ب`;
}

export function initials(name?: string): string {
  const clean = String(name || '').trim();
  if (!clean) return '؟';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0] || ''}${parts[1][0] || ''}`;
}

export function normalizeArabic(value: string): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function companyTone(company?: string): number {
  const s = String(company || '');
  let hash = 0;
  for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) % 9973;
  return hash % 6;
}

export function attachmentKind(contentType: string, filename: string): 'pdf' | 'image' | 'sheet' | 'doc' | 'text' | 'other' {
  const ct = String(contentType || '').toLowerCase();
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  if (ct.includes('pdf') || ext === 'pdf') return 'pdf';
  if (ct.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)) return 'image';
  if (ct.includes('spreadsheet') || ct.includes('excel') || ['xls', 'xlsx', 'csv'].includes(ext)) return 'sheet';
  if (ct.includes('word') || ['doc', 'docx'].includes(ext) || ['doc', 'docx'].includes(ext)) return 'doc';
  if (ct.startsWith('text/') || ['txt', 'md', 'json', 'log'].includes(ext)) return 'text';
  return 'other';
}

export function isValidEmailLoose(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
}

export function truncate(text: string, max: number): string {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

export function formatDDMMYYYY(value?: string | null): string {
  const d = toDate(value);
  if (!d) return '';
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

export function daysFromNowLabel(date?: string | null): string {
  const diff = deadlineDayDiff(date);
  if (diff === null) return '';
  if (diff === 0) return 'اليوم';
  if (diff === 1) return 'غدًا';
  if (diff === 2) return 'بعد غدٍ';
  if (diff < 0) return `منذ ${Math.abs(diff)} يوم`;
  return `بعد ${diff} أيام`;
}



type SuggestEmail = Pick<Email, 'category' | 'subject' | 'body' | 'summary' | 'action' | 'claimNumber' | 'clientName' | 'company'> & {
  priority?: string;
  courtCase?: { mode?: string } | null;
};

const TEMPLATE_HINTS: Array<{ test: RegExp; cats?: string[]; boost: string[] }> = [
  { test: /\bPV\b|محضر|enqu[eê]te|police|gendarmerie/i, cats: ['docs', 'status'], boost: ['pv', 'محضر', 'enquête', 'police'] },
  { test: /r[ée]f[ée]rence|référence définitive|مرجع|المرجع/i, cats: ['admin', 'info'], boost: ['référence', 'مرجع'] },
  { test: /convocation|expertise|خبرة|معاينة|médec|expert/i, cats: ['expertise'], boost: ['expertise', 'خبرة', 'convocation', 'معاينة'] },
  { test: /audience|report[ée]|fix[ée]|d[ée]lib[ée]r[ée]|jug[ée]|قرار|جلسة|مداولة|تأجيل/i, cats: ['status'], boost: ['audience', 'جلسة', 'تأجيل', 'مداولة', 'حكم', 'jugement'] },
  { test: /ex[ée]cution|notification|تبليغ|تنفيذ|r[èe]glement|cdra|ch[eè]que/i, cats: ['execution'], boost: ['exécution', 'تنفيذ', 'تبليغ', 'règlement', 'cdra'] },
  { test: /appel|استئناف|recours/i, cats: ['appeal'], boost: ['appel', 'استئناف'] },
  { test: /pourvoi|cassation|نقض/i, cats: ['appeal', 'admin'], boost: ['pourvoi', 'cassation', 'نقض'] },
  { test: /d[ée]sistement|d[ée]constitution|تنازل|سحب النيابة/i, cats: ['admin', 'appeal'], boost: ['désistement', 'تنازل'] },
  { test: /document|pi[eè]ce|joindre|transmet|remet|وثائق|مستند|مرفق/i, cats: ['docs'], boost: ['documents', 'وثائق', 'pièces', 'مرفق'] },
  { test: /accus[ée]|bien re[çc]u|استلام|توصلنا/i, cats: ['admin', 'status'], boost: ['accusé', 'استلام', 'reçu'] },
  { test: /ne fait pas partie|notre cabinet|g[ée]r[ée] par|confr[èe]re|محفظة|لا يخص/i, cats: ['admin'], boost: ['confrère', 'محفظة', 'géré', 'désigner'] },
  { test: /salaire|attestation|أجر|راتب/i, cats: ['docs', 'info'], boost: ['salaire', 'attestation', 'أجر'] },
];

export function suggestTemplatesForEmail(email: SuggestEmail, templates: Template[], limit = 4): Array<{ template: Template; score: number; reason: string }> {
  if (!templates.length) return [];
  const hay = normalizeArabic([email.subject, email.summary, email.action, email.body?.slice(0, 800), email.clientName, email.claimNumber, email.company].filter(Boolean).join(' '));
  const rawHay = [email.subject, email.summary, email.action, email.body?.slice(0, 1200)].filter(Boolean).join(' ');
  const scored = templates.map((tpl) => {
    let score = 0;
    const reasons: string[] = [];
    if (tpl.category === email.category) {
      score += 5;
      reasons.push('نفس تصنيف الرسالة');
    }
    if (email.courtCase?.mode === 'appeal' && tpl.category === 'appeal') score += 3;
    for (const hint of TEMPLATE_HINTS) {
      if (!hint.test.test(rawHay)) continue;
      if (hint.cats?.includes(tpl.category)) {
        score += 2;
        if (reasons.length < 2) reasons.push('ملائم لمضمون الرسالة');
      }
      const nameHay = normalizeArabic(`${tpl.name} ${tpl.subject} ${tpl.body.slice(0, 260)}`);
      for (const b of hint.boost) {
        const nb = normalizeArabic(b);
        if (nb && (nameHay.includes(nb) || hay.includes(nb))) {
          score += 1;
        }
      }
    }
    // direct token overlap
    const words = normalizeArabic(`${tpl.name} ${tpl.subject}`).split(/\s+/).filter((w) => w.length > 3).slice(0, 12);
    for (const w of words) {
      if (hay.includes(w)) score += 0.35;
    }
    return { template: tpl, score, reason: reasons[0] || (tpl.category === email.category ? 'نفس تصنيف الرسالة' : 'قالب مناسب') };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || (b.template.updatedAt || '').localeCompare(a.template.updatedAt || ''))
    .slice(0, limit);
}
