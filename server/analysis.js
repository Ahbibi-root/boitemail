import { CATEGORY_LABELS, PRIORITY_LABELS, PRIORITY_SLA, TONES } from './constants.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

const ARABIC_MONTHS = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

const MONTH_ALIASES = {
  يناير: 0, جانفي: 0, فبراير: 1, فيفري: 1, مارس: 2, أبريل: 3, ابريل: 3, أفريل: 3,
  ماي: 4, مايو: 4, يونيو: 5, جوان: 5, يونيه: 5, يوليو: 6, جويلية: 6, يوليوز: 6,
  أغسطس: 7, اغسطس: 7, أوت: 7, غشت: 7, سبتمبر: 8, شتنبر: 8, أكتوبر: 9, اكتوبر: 9,
  تشرين1: 9, أكتوبر2: 9, نوفمبر: 10, نونبر: 10, دجنبر: 11, ديسمبر: 11, ديسمبر2: 11,
};

export function formatArabicDate(value) {
  if (!value) return 'غير محددة';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'غير محددة';
  return `${d.getDate()} ${ARABIC_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function dateOnly(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseDateOnly(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str || ''));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
}

/** Try to guess the insurance company from the sender display name / domain. */
export function deriveCompany(from = {}) {
  const name = String(from.name || '').trim();
  const email = String(from.email || '').trim().toLowerCase();
  const domain = email.includes('@') ? email.split('@')[1] : '';
  const root = domain.split('.')[0] || '';
  const generic = new Set(['gmail', 'googlemail', 'outlook', 'hotmail', 'yahoo', 'icloud', 'live', 'protonmail', 'mail', 'example']);

  const companyMarkers = /(شركة|مؤسسة|مجموعة|تعاونية|اتحاد|assur|insurance|تأمين|تامين)/i;
  const roleMarkers = /(قسم|إدارة|ادارة|مصلحة|خدمة|المديرية|نيابة|وكالة|مندوب)/;
  if (name && companyMarkers.test(name) && !roleMarkers.test(name) && name.length <= 70) {
    return name;
  }
  if (root && !generic.has(root) && root.length > 1) {
    return root
      .replace(/[-_]+/g, ' ')
      .replace(/\b[a-z]/g, (c) => c.toUpperCase())
      .replace(/\b(Assurance|Assurances|Insurance|Assur|Ins)\b/gi, '')
      .trim() || root;
  }
  return name || 'غير محدد';
}

function normalizeArabic(text) {
  return String(text || '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .toLowerCase();
}

export function detectCategory(email) {
  const subject = normalizeArabic(email.subject);
  const body = normalizeArabic(email.body);
  const scores = { docs: 0, info: 0, instructions: 0, appeal: 0 };
  const add = (cat, n) => { scores[cat] += n; };

  // Subject has the strongest signal.
  if (/استئناف|الطعن|طعن|الحكم الابتدائي|محكمه الاستئناف/.test(subject)) add('appeal', 6);
  if (/تعليمات|قرار|تسويه|رفض|موافقه|موقف|تغطيه/.test(subject)) add('instructions', 5);
  if (/وثائق|مستندات|وثيقه|شهاده|فاتوره|فواتير|محضر|تقرير|بوالص|بوليصة|كشف/.test(subject)) add('docs', 5);
  if (/معلومات|استفسار|توضيح|بيانات|متابعه|تحديث/.test(subject)) add('info', 5);

  const has = (re) => re.test(body);

  // Appeal
  if (has(/استئناف/)) add('appeal', 3);
  if (has(/الطعن|طعن/)) add('appeal', 2);
  if (has(/الحكم الابتدائي/)) add('appeal', 2);
  if (has(/محكمه الاستئناف/)) add('appeal', 2);
  if (has(/مذكره الاستئناف/)) add('appeal', 1);

  // Instructions / decisions
  if (has(/تعليمات/)) add('instructions', 2);
  if (has(/تسويه/)) add('instructions', 2);
  if (has(/نرفض|ترفض|رفض/)) add('instructions', 2);
  if (has(/مقترح|تقترح/)) add('instructions', 1);
  if (has(/موافقه كتابيه|موافقتكم الكتابيه/)) add('instructions', 2);
  if (has(/نحيطكم علما/)) add('instructions', 1);
  if (has(/قرار/)) add('instructions', 2);
  if (has(/موقف/)) add('instructions', 1);
  if (has(/نبلغكم|تبلغكم/)) add('instructions', 1);

  // Documents
  if (has(/وثائق|مستندات/)) add('docs', 2);
  if (has(/نرجو تزويدنا|يرجي تزويدنا|موافاتنا بالوثائق|تزويدنا بالوثائق/)) add('docs', 2);
  if (has(/نرفق|نرفق لكم|طيه/)) add('docs', 1);
  if (has(/نسخه|نسخ واضحه|نسخ من/)) add('docs', 1);
  if (has(/فاتوره|فواتير/)) add('docs', 1);
  if (has(/محضر/)) add('docs', 1);
  if (has(/شهاده/)) add('docs', 1);
  if (has(/تقرير/)) add('docs', 1);
  if (has(/بوالص|بوليصة/)) add('docs', 1);
  if (has(/كشف الجرد|كشف/)) add('docs', 1);

  // Information
  if (has(/معلومات/)) add('info', 2);
  if (has(/استفسار/)) add('info', 2);
  if (has(/توضيح|توضيحات/)) add('info', 2);
  if (has(/نفيدكم بانا بصدد|بصدد التحقق/)) add('info', 1);
  if (has(/تاكيد/)) add('info', 1);
  if (has(/بيانات/)) add('info', 1);

  let best = 'info';
  let bestScore = 0;
  for (const cat of ['appeal', 'instructions', 'docs', 'info']) {
    if (scores[cat] > bestScore) {
      best = cat;
      bestScore = scores[cat];
    }
  }
  return best;
}

export function extractDeadline(email) {
  const body = String(email.body || '');
  const norm = normalizeArabic(body);
  const base = new Date(email.date || Date.now());
  const ref = Number.isNaN(base.getTime()) ? new Date() : base;

  const addDays = (n) => {
    const d = new Date(ref.getTime() + n * DAY);
    return dateOnly(d);
  };

  // Explicit date like "قبل 28 دجنبر 2026" / "قبل تاريخ 28 ديسمبر 2026"
  const monthPattern = Object.keys(MONTH_ALIASES).sort((a, b) => b.length - a.length).join('|');
  const explicit = new RegExp(`(?:قبل(?: تاريخ)?|في موعد أقصاه|قبل يوم)\\s+(\\d{1,2})\\s+(${monthPattern})(?:\\s+(\\d{4}))?`).exec(norm);
  if (explicit) {
    const day = Number(explicit[1]);
    const month = MONTH_ALIASES[explicit[2]];
    const year = explicit[3] ? Number(explicit[3]) : ref.getFullYear();
    if (month !== undefined && day >= 1 && day <= 31) {
      const d = new Date(year, month, day);
      if (d.getMonth() === month) {
        // If no year and date already far in the past, assume next year.
        if (!explicit[3] && d.getTime() < ref.getTime() - 180 * DAY) d.setFullYear(year + 1);
        return dateOnly(d);
      }
    }
  }

  if (/بعد غد/.test(norm)) return addDays(2);
  if (/غدا|غدًا/.test(norm)) return addDays(1);

  let m = /خلال\s+(?:اجل\s+)?(\d+)\s*ساعه/.exec(norm);
  if (m) {
    const d = new Date(ref.getTime() + Number(m[1]) * HOUR);
    return dateOnly(d);
  }
  m = /خلال\s+(?:اجل\s+)?(\d+)\s*(?:يوم|ايام)/.exec(norm);
  if (m) return addDays(Number(m[1]));
  m = /خلال\s+(?:اجل\s+)?(\d+)\s*(?:اسبوع|اسابيع)/.exec(norm);
  if (m) return addDays(Number(m[1]) * 7);
  if (/خلال\s+(?:اجل\s+)?اسبوع/.test(norm)) return addDays(7);
  if (/خلال\s+(?:اجل\s+)?(?:شهر|شهرين)/.test(norm)) return addDays(30);
  if (/نهايه الاسبوع/.test(norm)) {
    const diff = (5 - ref.getDay() + 7) % 7 || 7; // next Friday
    return addDays(diff);
  }
  if (/قبل نهايه اليوم|نهايه اليوم/.test(norm)) return dateOnly(ref);
  return null;
}

export function detectPriority(email, category, deadline) {
  const norm = normalizeArabic(`${email.subject}\n${email.body}`);
  let score = 0;
  const triggers = [];

  if (/عاجل|مستعجل|فورا|فوري|باقصي سرعه|في اقرب وقت ممكن جدا/.test(norm)) {
    score += 3;
    triggers.push('الرسالة تحمل صيغة الاستعجال');
  }
  if (/خلال\s*(24|48)\s*ساعه|خلال\s*(يوم|يومين)|قبل نهايه اليوم/.test(norm)) {
    score += 3;
    triggers.push('مهلة صريحة خلال 24 إلى 48 ساعة');
  }
  if (/نهايه الاسبوع/.test(norm)) {
    score += 1;
    triggers.push('مهلة قبل نهاية الأسبوع');
  }
  if (/نرفض|ترفض|رفض|تعليق|تثبيت الموقف|نهائيا|فسخ|الغاء|اسقاط|انقضاء/.test(norm)) {
    score += 2;
    triggers.push('قرار يمس حقوق الموكل أو يوقف معالجة الملف');
  }
  if (/تسويه|موافقه كتابيه|تفويض|مخالصه/.test(norm)) {
    score += 1;
    triggers.push('يتطلب قرارًا أو موافقة من الموكل');
  }
  if (/للاطلاع|دون استعجال|لا يستدعي|الاجال المعتاده|اجراء روتيني/.test(norm)) {
    score -= 2;
    triggers.push('متابعة إدارية دون استعجال');
  }

  if (deadline) {
    const dl = parseDateOnly(deadline);
    if (dl) {
      const remaining = dl.getTime() - Date.now();
      if (remaining <= 2 * DAY) {
        score += 3;
        triggers.push('المهلة المذكورة في الرسالة تنتهي خلال يومين أو أقل');
      }
    }
  }

  let priority = 'normal';
  if (score >= 5) priority = 'urgent';
  else if (score >= 3) priority = 'high';
  else if (score <= -2) priority = 'low';

  let reason;
  if (triggers.length) {
    const uniq = [...new Set(triggers)].slice(0, 2).join('، و');
    reason = `${uniq.charAt(0).toUpperCase()}${uniq.slice(1)}.`;
    if (deadline) reason += ` المهلة: ${formatArabicDate(deadline)}.`;
  } else {
    const map = {
      urgent: 'مضمون الرسالة يتطلب استجابة عاجلة خلال 24 ساعة.',
      high: 'الرسالة تتضمن إجراءً مهمًا يتطلب ردًا خلال 48 ساعة.',
      normal: 'إجراء روتيني بمهلة عادية.',
      low: 'للاطلاع أو متابعة إدارية دون استعجال.',
    };
    reason = map[priority];
  }
  return { priority, priorityReason: reason, score };
}

export function extractClientName(email) {
  const body = String(email.body || '');
  const patterns = [
    /ورثة\s+المرحوم(?:ة)?\s+([^،,.؛;\n]{2,55})/,
    /(?:الموكل(?:ة)?|موكلتنا|موكلنا|المؤمن\s+له|المؤمن\s+لها|المؤمن(?:ة)?)\s+(?:السيد(?:ة)?\s+|الأستاذ(?:ة)?\s+|الحاج\s+|الحاجة\s+)?([^،,.؛;\n]{2,60})/,
    /لفائدة\s+(?:الموكل(?:ة)?\s+|موكلتنا\s+|موكلنا\s+)?([^،,.؛;\n]{2,55})/,
    /المرحوم(?:ة)?\s+([^،,.؛;\n]{2,50})/,
  ];
  const cutWords = [' على ', ' في ', ' من ', ' بشأن ', ' بخصوص ', ' لدى ', ' كما ', ' وسنوافي', ' وسنوافيكم', ' قبل ', ' بأن ', ' أنه ', ' أنها ', ' لدي ', ' بتاريخ ', ' البالغ'];
  for (const re of patterns) {
    const m = re.exec(body);
    if (!m) continue;
    let name = m[1].trim();
    for (const w of cutWords) {
      const idx = name.indexOf(w);
      if (idx > 1) name = name.slice(0, idx);
    }
    name = name.replace(/^(السيد(?:ة)?|الأستاذ(?:ة)?|الحاج(?:ة)?)\s+/, '').replace(/[(:؛;،,.\s]+$/g, '').trim();
    if (name.length >= 2 && name.length <= 60 && !/^(على|في|من|أن|عدم|مضمون|الموكل|الشركة)\b/.test(name)) {
      // Keep "ورثة المرحوم ..." prefix when it came from the first pattern.
      if (re === patterns[0]) name = `ورثة المرحوم ${name}`;
      return name;
    }
  }
  return 'غير محدد';
}

export function extractClaimNumber(email) {
  const text = `${email.subject || ''}\n${email.body || ''}`;
  const patterns = [
    /(?:الملف|ملف|المطالبة|مطالبة|الوثيقة|وثيقة|عدد|رقم)\s*(?:رقم\s*)?([A-Za-z]{1,6}[-/][A-Za-z0-9/-]{2,})/,
    /\b([A-Z]{2,6}-\d{2,4}(?:-[A-Za-z0-9]{1,8})?)\b/,
    /(?:الملف|ملف|المطالبة|مطالبة)\s*(?:رقم\s*)?(\d{3,}(?:[/-]\d{2,})*)/,
  ];
  for (const re of patterns) {
    const m = re.exec(text);
    if (m) return m[1].replace(/[.,;،؛:]$/g, '');
  }
  return '';
}

function extractSummary(email) {
  const rawLines = String(email.body || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const skip = /^(السيد|السيدة|الأستاذ|الأستاذة|حضرة|تحية|سلام|إلى|من:|وتفضلوا|وتفضل|مع فائق|شكرا|نادية|مهدي|ريم|عمر|سلمى|يوسف)/;
  const paragraphs = [];
  let current = [];
  for (const line of rawLines) {
    if (/^(تحية طيبة|تحية طيبة وبعد|تحية طيبة،|وبعد،?|تحية طيبة وبعد،)[،,.!]*$/.test(line)) continue;
    if (skip.test(line)) {
      if (/^(وتفضلوا|وتفضل|مع فائق)/.test(line)) break;
      continue;
    }
    if (/^\d+[.)\-–]/.test(line) || /^[-•*]\s/.test(line)) {
      if (current.length) { paragraphs.push(current.join(' ')); current = []; }
      paragraphs.push(line.replace(/^[-•*]\s*/, ''));
      continue;
    }
    current.push(line);
    if (line.endsWith('.') || line.endsWith('،') || line.endsWith(':')) {
      // keep building paragraph; blank lines are absent after filtering, so break on sentence-ending + length
      if (current.join(' ').length > 90) {
        paragraphs.push(current.join(' '));
        current = [];
      }
    }
  }
  if (current.length) paragraphs.push(current.join(' '));

  // Prefer the first substantial paragraph, utilising up to ~42 words.
  const candidates = paragraphs.filter((p) => p.length >= 25);
  const chosen = candidates[0] || paragraphs.join(' ') || email.subject || '';
  const words = chosen.replace(/\s+/g, ' ').trim().split(' ');
  let summary = words.slice(0, 40).join(' ');
  if (words.length > 40) summary += '…';
  if (summary && !/[.؟!…]$/.test(summary)) summary += '.';
  if (summary.length < 40 && email.subject) summary = `${email.subject}. ${summary}`;
  return summary.slice(0, 700);
}

function extractKeyPoints(email, category, deadline) {
  const bullets = String(email.body || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^(\d+[.)\-–]|[-•*])\s+/.test(l))
    .map((l) => l.replace(/^(\d+[.)\-–]|[-•*])\s+/, '').trim())
    .filter((l) => l.length > 8 && l.length < 190)
    .slice(0, 3);
  if (bullets.length >= 2) return bullets;
  const points = [];
  if (email.claimNumber) points.push(`رقم الملف/المطالبة: ${email.claimNumber}`);
  points.push(`نوع الطلب: ${CATEGORY_LABELS[category]}`);
  if (deadline) points.push(`المهلة المذكورة: ${formatArabicDate(deadline)}`);
  return points.slice(0, 3);
}

const ACTION_BY_CATEGORY = {
  docs: 'تجميع الوثائق المطلوبة ومطابقتها مع الأصل وإرسالها إلى الشركة مع طلب تأكيد الاستلام قبل انتهاء المهلة.',
  info: 'التحقق من المعلومات المطلوبة لدى الموكل وموافاة الشركة بالتوضيحات أو الوثائق المؤيدة في أقرب أجل.',
  instructions: 'عرض التعليمات على الموكل ودراسة أثرها على الملف، ثم إعداد الرد المناسب أو التحفظ الكتابي قبل انتهاء المهلة.',
  appeal: 'إعداد ملف الاستئناف ومذكرة الدفوع وتزويد الشركة بالوثائق المطلوبة وتحديد موعد الجلسة الأولى فور تبليغها.',
};

/** Heuristic, offline analysis used as fallback and when the local engine is active. */
export function analyzeLocally(email) {
  const deadline = extractDeadline(email);
  const category = detectCategory(email);
  const { priority, priorityReason } = detectPriority(email, category, deadline);
  const company = email.company && email.company !== 'غير محدد' ? email.company : deriveCompany(email.from);
  const claimNumber = extractClaimNumber(email) || email.claimNumber || '';
  const clientName = extractClientName(email);
  const summary = extractSummary(email);
  return {
    summary,
    category,
    priority,
    priorityReason,
    clientName: clientName !== 'غير محدد' ? clientName : email.clientName || 'غير محدد',
    claimNumber,
    deadline,
    action: ACTION_BY_CATEGORY[category],
    keyPoints: extractKeyPoints({ ...email, claimNumber }, category, deadline),
    company,
    analysisSource: 'local',
    aiProvider: null,
    analyzedAt: new Date().toISOString(),
  };
}

/* ------------------------------------------------------------------ */
/* Attachment summaries (offline fallback).                            */
/* ------------------------------------------------------------------ */

function humanFileType(filename, contentType) {
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  const map = {
    pdf: 'ملف PDF',
    doc: 'مستند Word',
    docx: 'مستند Word',
    xls: 'جدول Excel',
    xlsx: 'جدول Excel',
    csv: 'ملف CSV',
    txt: 'ملف نصي',
    png: 'صورة',
    jpg: 'صورة',
    jpeg: 'صورة',
    webp: 'صورة',
    gif: 'صورة',
    svg: 'رسم توضيحي',
  };
  if (map[ext]) return map[ext];
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('pdf')) return 'ملف PDF';
  if (ct.startsWith('image/')) return 'صورة';
  if (ct.includes('word')) return 'مستند Word';
  if (ct.includes('excel') || ct.includes('spreadsheet')) return 'جدول Excel';
  if (ct.startsWith('text/')) return 'ملف نصي';
  return 'مرفق';
}

export function summarizeAttachmentLocally({ filename, contentType, text, email }) {
  const typeLabel = humanFileType(filename, contentType);
  const ctxBits = [];
  if (email?.company) ctxBits.push(email.company);
  if (email?.claimNumber) ctxBits.push(`الملف ${email.claimNumber}`);
  const ctx = ctxBits.length ? ` ضمن مراسلات ${ctxBits.join(' – ')}` : '';

  const clean = String(text || '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 1 && !/^[\d\s.,;:|\-–_/]+$/.test(l))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length < 25) {
    return `مرفق «${filename}» (${typeLabel})${ctx}. لا يتوفر نص قابل للاستخراج من هذا الملف — قد يكون صورة أو مستندًا ممسوحًا ضوئيًا — ويمكن معاينته وتنزيله من النافذة.`;
  }

  const sentences = clean.split(/(?<=[.!؟?])\s+/).filter((s) => s.trim().length > 8);
  const picked = [];
  let words = 0;
  for (const s of sentences.length ? sentences : [clean]) {
    const w = s.trim().split(/\s+/).length;
    if (words + w > 58 && picked.length) break;
    picked.push(s.trim());
    words += w;
    if (words >= 46 && picked.length >= 2) break;
  }
  let excerpt = picked.join(' ').trim();
  if (!excerpt) excerpt = clean;
  if (excerpt.length > 430) excerpt = `${excerpt.slice(0, 427).trimEnd()}…`;
  if (!/[.؟!…]$/.test(excerpt)) excerpt += '…';
  return `مرفق «${filename}» (${typeLabel})${ctx}. أبرز ما يتضمنه: ${excerpt}`;
}

/* ------------------------------------------------------------------ */
/* Local draft generation (fallback when no AI provider is active).    */
/* ------------------------------------------------------------------ */

function renderVars(text, email, config) {
  const signature = config?.preferences?.signature || 'يحيى سعدي\nمحامٍ – قانون التأمين';
  const today = new Date();
  const values = {
    company: email.company || deriveCompany(email.from),
    sender_name: email.from?.name || 'السيد(ة)',
    client_name: email.clientName || 'الموكل(ة)',
    claim_number: email.claimNumber || '—',
    category: CATEGORY_LABELS[email.category] || '',
    priority: PRIORITY_LABELS[email.priority] || '',
    subject: email.subject || '',
    date: formatArabicDate(today),
    signature,
    lawyer_name: signature.split('\n')[0] || 'المحامي',
  };
  return String(text || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, key) => (key in values ? values[key] : `{{${key}}}`));
}

/** Render an answer template with the data of a given email. */
export function renderTemplate(template, email, config) {
  return {
    subject: renderVars(template.subject, email, config).replace(/\s+/g, ' ').trim(),
    body: renderVars(template.body, email, config),
  };
}

function defaultToneParagraph(tone) {
  if (tone === 'firm') {
    return 'ونسجل في هذا الإطار تحفظنا على أي إجراء من شأنه المساس بحقوق موكلنا، مع احتفاظه بكامل الحقوق القانونية التي يخولها له القانون والعقد.';
  }
  if (tone === 'cooperative') {
    return 'ونشكركم مسبقًا على تعاونكم، ونبقى رهن إشارتكم لأي توضيح أو وثيقة إضافية ترونها ضرورية.';
  }
  return '';
}

function categoryParagraphs(category, tone) {
  const concise = tone === 'concise';
  const firm = tone === 'firm';
  switch (category) {
    case 'docs':
      return [
        concise
          ? 'نحيطكم علمًا بأننا بصدد تجميع الوثائق المطلوبة وسنوافيكم بها في أقرب أجل ممكن.'
          : 'نحيطكم علمًا بأننا توصلنا بطلبكم ونحن بصدد تجميع الوثائق المطلوبة ومطابقتها مع الأصول قبل إرسالها إليكم كاملة وواضحة.',
        ...(concise ? [] : ['ونرجو في المقابل التكرم بتأكيد استلامها كتابيًا، وإشعارنا فورًا بأي وثيقة إضافية ترونها ضرورية لاستكمال دراسة الملف.']),
      ];
    case 'info':
      return [
        concise
          ? 'نفيدكم بأننا بصدد التحقق من المعلومات المطلوبة وسنوافيكم بالتوضيحات اللازمة في أقرب وقت.'
          : 'نفيدكم بأننا بصدد التحقق من المعلومات المطلوبة لدى موكلنا وفي ضوء وثائق الملف، وسنوافيكم بالتوضيحات أو الوثائق المؤيدة في أقرب أجل ممكن.',
        ...(firm ? ['ونرجو أن يكون أي طلب إضافي محددًا ومعللًا، مع تحفظنا على أي أثر قد يترتب على تأخير البت في الملف.'] : concise ? [] : ['ونبقى رهن إشارتكم لأي توضيح إضافي.']),
      ];
    case 'instructions':
      return [
        concise
          ? 'نؤكد توصلنا بتعليماتكم ونحيطكم علمًا بأننا أطلعنا الموكل على مضمونها.'
          : 'نؤكد لكم توصلنا بتعليماتكم، ونحيطكم علمًا بأننا أطلعنا موكلنا على مضمونها وسنوافيكم بموقفه الكتابي وما يتطلبه ذلك من إجراءات في أقرب أجل.',
        ...(firm
          ? ['مع تسجيلنا التحفظ على أي مضمون من شأنه المساس بحقوق موكلنا، واحتفاظنا بحقه في طلب الأساس القانوني والتعاقدي لكل إجراء تتخذونه.'.replace('مع تسجيلنا', 'ونسجل')]
          : concise ? [] : ['ونرجو موافاتنا بأي وثائق أو معطيات إضافية ترونها ضرورية لدراسة التعليمات.']),
      ];
    case 'appeal':
      return [
        concise
          ? 'نؤكد استلام تعليمات فتح مرحلة الاستئناف، ونحن بصدد إعداد ملف الاستئناف ومذكرة الدفوع.'
          : 'نؤكد لكم توصلنا بتعليماتكم الرامية إلى فتح مرحلة الاستئناف، ونحيطكم علمًا بأننا شرعنا في إعداد ملف الاستئناف ومذكرة الدفوع استنادًا إلى عناصر الملف والدفوع المثارة أمام المحكمة الابتدائية.',
        ...(concise ? [] : ['وسنوافيكم بالوثائق المطلوبة وفق الآجال المتفق عليها، كما سنوافيكم بتاريخ الجلسة الأولى أمام محكمة الاستئناف فور تحديده.']),
      ];
    default:
      return ['نفيدكم بأننا توصلنا برسالتكم ونحن بصدد دراستها وسنوافيكم بجوابنا في أقرب أجل.'];
  }
}

export function buildLocalDraft(email, config, { tone = 'formal', templateBody = '' } = {}) {
  const safeTone = tone in TONES ? tone : 'formal';
  const signature = config?.preferences?.signature || 'يحيى سعدي\nمحامٍ – قانون التأمين';
  const greeting = `السيد(ة) ${email.from?.name || 'المحترم(ة)'} المحترم(ة)،`;
  const subject = /^رد\s*:/.test(email.subject || '') ? email.subject : `رد: ${email.subject || 'رسالتكم'}`;

  // If the user supplied a template and no cloud AI is active, a rendered template is the safest fallback.
  if (templateBody) {
    const renderedBody = renderVars(templateBody, email, config);
    const extra = safeTone === 'firm'
      ? '\n\nونسجل تحفظنا على أي إجراء من شأنه المساس بحقوق موكلنا، مع احتفاظه بكامل حقوقه القانونية.'
      : safeTone === 'cooperative'
        ? '\n\nونشكركم على تعاونكم ونبقى رهن إشارتكم.'
        : '';
    if (extra && renderedBody.includes(signature.split('\n')[0])) {
      const firstLine = signature.split('\n')[0];
      const idx = renderedBody.indexOf(firstLine);
      const withExtra = `${renderedBody.slice(0, idx).trimEnd()}${extra}\n\n${renderedBody.slice(idx)}`;
      return { subject, body: withExtra, source: 'local', provider: null };
    }
    return { subject, body: renderedBody, source: 'local', provider: null };
  }

  const dateText = formatArabicDate(email.date);
  const refParts = [`إشارة إلى رسالتكم المؤرخة في ${dateText}`];
  if (email.subject) refParts.push(`بخصوص «${email.subject.replace(/^رد\s*:\s*/, '')}»`);
  let ref = refParts.join(' ');
  const link = [];
  if (email.claimNumber) link.push(`الملف رقم ${email.claimNumber}`);
  if (email.clientName && email.clientName !== 'غير محدد') link.push(`الخاص بـ${email.clientName}`);
  if (link.length) ref += `، المتعلق بـ${link.join(' ')}`;
  ref += '.';

  const paragraphs = [];
  paragraphs.push(greeting);
  paragraphs.push('تحية طيبة وبعد،');
  paragraphs.push(ref);
  paragraphs.push(...categoryParagraphs(email.category, safeTone));

  if (email.deadline && safeTone !== 'concise') {
    paragraphs.push(`ونحيطكم علمًا بأننا ندرك الأهمية الخاصة للمهلة المحددة في ${formatArabicDate(email.deadline)}، وسنعمل على موافاتكم بما يلزم قبل انقضائها.`);
  }
  const toneP = defaultToneParagraph(safeTone);
  if (toneP) paragraphs.push(toneP);
  paragraphs.push('وتفضلوا بقبول فائق الاحترام،');
  paragraphs.push(signature);

  return { subject, body: paragraphs.join('\n\n'), source: 'local', provider: null };
}
