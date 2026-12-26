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

/** Lowercase + strip French diacritics so regexes can match both accented and plain text. */
function foldLatin(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const FRENCH_MONTHS = [
  'janvier', 'février', 'mars', 'avril', 'mai', 'juin',
  'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre',
];

const FRENCH_MONTHS_FOLDED = {
  janvier: 0, fevrier: 1, mars: 2, avril: 3, mai: 4, juin: 5,
  juillet: 6, aout: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11,
};

/** Format an ISO date (YYYY-MM-DD or full ISO) as a readable French date. */
export function formatFrenchDate(value) {
  if (!value) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.getDate() === 1 ? '1er' : String(d.getDate());
  return `${day} ${FRENCH_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function frDateOnly(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Split a long text into candidate sentences/lines (Arabic + French friendly).
 * A punctuation mark only ends a sentence when followed by whitespace and an
 * uppercase/Arabic letter, so references like "N.REF 2024.3400" or numbers
 * such as "6.335,86" are not torn apart (important for OCR text, where all
 * lines are often joined with spaces).
 */
function toSentences(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.!?;؟])\s+(?=[A-ZÀ-ÖØ-Þ\u0600-\u06FF«"(])/))
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter((s) => s.length >= 12);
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

  // French signals (attachments / correspondence from French-speaking insurers).
  const frSubject = foldLatin(email.subject);
  const frBody = foldLatin(email.body);
  const frHas = (re) => re.test(frBody);

  // Only actual appeal wording counts as an appeal; a judgment/receipt of a
  // decision being mentioned does NOT mean the client wants to appeal.
  if (/\b(appel|recours|pourvoi|interjet\w*|procedure d'appel|cour d'appel)\b/.test(frSubject)) add('appeal', 6);
  if (/\b(instruction|instructions|decision|refus|rejet|accord|acceptation|indemnisation|offre|transaction|reglement|position|jugement|condamnation)\b/.test(frSubject)) add('instructions', 5);
  if (/\b(piece|pieces|document|documents|justificatif|justificatifs|facture|factures|attestation|certificat|rapport|proces-verbal|pv|quittance)\b/.test(frSubject)) add('docs', 5);
  if (/\b(information|informations|renseignement|renseignements|demande|confirmation|precisions?)\b/.test(frSubject)) add('info', 5);

  if (frHas(/\b(nous interjetons appel|interjetons appel|former appel|interjeter appel|appel de la decision|procedure d'appel|cour d'appel)\b/)) add('appeal', 4);
  if (frHas(/\b(appel|recours|pourvoi)\b/)) add('appeal', 1);
  if (frHas(/\b(decision|instructions?|position|refus|rejet|suspension|resiliation|mainlevee|forclusion|decheance|jugement|arret|condamnation)\b/)) add('instructions', 2);
  if (frHas(/\b(accord|acceptation|indemnisation|offre|transaction|reglement|proposition)\b/)) add('instructions', 1);
  if (frHas(/\b(pieces?|documents?|justificatifs?|factures?|attestation|certificat|rapport|proces-verbal|quittance|bulletins? de soins?|compte rendu)\b/)) add('docs', 2);
  if (frHas(/\b(merci de (nous )?(transmettre|fournir|communiquer|envoyer|adresser|joindre)|veuillez (nous )?(transmettre|fournir|communiquer|envoyer|adresser|joindre)|nous vous prions de (nous )?(transmettre|fournir|communiquer|envoyer|adresser|joindre))\b/)) add('docs', 2);
  if (frHas(/\b(informations?|renseignements?|confirmation|precisions?|demande de renseignements?)\b/)) add('info', 2);
  if (frHas(/\b(pour information|a titre informatif|pour votre information)\b/)) add('info', 1);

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

  // French deadlines (explicit date or relative delay).
  const fr = foldLatin(body);
  const frBase = new Date(email.date || Date.now());
  const frRef = Number.isNaN(frBase.getTime()) ? new Date() : frBase;
  const frAddDays = (n) => frDateOnly(new Date(frRef.getTime() + n * DAY));
  const frMonths = Object.keys(FRENCH_MONTHS_FOLDED).sort((a, b) => b.length - a.length).join('|');
  const frExplicit = new RegExp(
    `(?:avant le|au plus tard le|d'ici le|date limite[^\\d]{0,20}?le|pour le)\\s+(\\d{1,2})(?:er)?\\s+(${frMonths})(?:\\s+(\\d{4}))?`,
  ).exec(fr);
  if (frExplicit) {
    const day = Number(frExplicit[1]);
    const month = FRENCH_MONTHS_FOLDED[frExplicit[2]];
    const year = frExplicit[3] ? Number(frExplicit[3]) : frRef.getFullYear();
    if (month !== undefined && day >= 1 && day <= 31) {
      const d = new Date(year, month, day);
      if (d.getMonth() === month) {
        if (!frExplicit[3] && d.getTime() < frRef.getTime() - 180 * DAY) d.setFullYear(year + 1);
        return frDateOnly(d);
      }
    }
  }
  let fm = /\b(?:dans un delai de|sous|d'ici|dans les)\s+(\d{1,3})\s*(heures?|jours?|semaines?|mois)\b/.exec(fr);
  if (fm) {
    const n = Number(fm[1]);
    const unit = fm[2];
    if (/^heure/.test(unit)) return frDateOnly(new Date(frRef.getTime() + n * HOUR));
    if (/^jour/.test(unit)) return frAddDays(n);
    if (/^semaine/.test(unit)) return frAddDays(n * 7);
    if (/^mois/.test(unit)) return frAddDays(n * 30);
  }
  fm = /\b(?:sous|dans les?)\s+(\d{1,3})\s*h\b/.exec(fr);
  if (fm) return frDateOnly(new Date(frRef.getTime() + Number(fm[1]) * HOUR));
  if (/\b(avant|d'ici|pour)\s+la fin de la journee\b/.test(fr)) return frDateOnly(frRef);
  if (/\b(avant|d'ici|pour)\s+la fin de la semaine\b/.test(fr)) {
    const diff = (5 - frRef.getDay() + 7) % 7 || 7;
    return frAddDays(diff);
  }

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
    score += 5;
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

  // French urgency / decision signals.
  const fr = foldLatin(`${email.subject}\n${email.body}`);
  if (/\b(urgent|urgente|urgence|imperatif|imperative|immediatement|au plus vite|dans les plus brefs delais|des que possible|sans delai)\b/.test(fr)) {
    score += 5;
    triggers.push('الرسالة تحمل صيغة الاستعجال (urgent / sans délai)');
  }
  if (/\b(sous|dans les?)\s*(24|48)\s*(h|heures?)\b|\bavant la fin de la journee\b|\baujourd'hui meme\b/.test(fr)) {
    score += 3;
    triggers.push('مهلة صريحة خلال 24 إلى 48 ساعة');
  }
  if (/\bavant la fin de la semaine\b|\bd'ici la fin de la semaine\b/.test(fr)) {
    score += 1;
    triggers.push('مهلة قبل نهاية الأسبوع');
  }
  if (/\b(refus|rejet|suspension|resiliation|mainlevee|forclusion|decheance|opposition|mise en demeure)\b/.test(fr)) {
    score += 2;
    triggers.push('قرار يمس حقوق الموكل أو يوقف معالجة الملف');
  }
  if (/\b(transaction|accord|acceptation|proposition|indemnisation|offre)\b/.test(fr)) {
    score += 1;
    triggers.push('يتطلب قرارًا أو موافقة من الموكل');
  }
  if (/\b(pour information|a titre informatif|pour votre information|sans urgence)\b/.test(fr)) {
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
  // French explicit client / insured patterns only. Generic "Monsieur X" is
  // deliberately ignored: in correspondence it is usually the addressee or a
  // city ("Monsieur Casablanca"), not the client.
  const fr = String(body || '');
  const frPatterns = [
    /\b(?:notre client(?:e)?|notre assure(?:e)?|l'assure(?:e)?|assure(?:e)?|pour le compte de|agissant pour)\s+(?:M\.?|Mme|Monsieur|Madame)?\s*([A-ZÀ-ÖØ-Þ][\p{L}'-]+(?:\s+[A-ZÀ-ÖØ-Þ][\p{L}'-]+){0,3})/u,
  ];
  for (const re of frPatterns) {
    const m = re.exec(fr);
    if (m && m[1] && m[1].length >= 2) return m[1].trim().slice(0, 80);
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
  const skip = /^(—|–|-\s*مرفق|مرفق\s*:|—\s*مرفق|السيد|السيدة|الأستاذ|الأستاذة|حضرة|تحية|سلام|إلى|من:|وتفضلوا|وتفضل|مع فائق|شكرا|نادية|مهدي|ريم|عمر|سلمى|يوسف|madame|madam|monsieur|mademoiselle|cher\b|bonjour|salutations|nous vous prions|veuillez agréer|bien cordialement|cordialement|objet\s*:|réf(?:érence)?\s*:|ref\s*:|nos réf|v\/réf|affaire\s*:|dossier\s*(?:n°|no|:))/i;
  const paragraphs = [];
  let current = [];
  for (const line of rawLines) {
    if (/^(تحية طيبة|تحية طيبة وبعد|تحية طيبة،|وبعد،?|تحية طيبة وبعد،|bonjour|madame,?|monsieur,?|madame, monsieur,?)[،,.!]*$/i.test(line)) continue;
    if (skip.test(line)) {
      if (/^(وتفضلوا|وتفضل|مع فائق|nous vous prions|veuillez agréer|bien cordialement|cordialement)/i.test(line)) break;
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

const INSTRUCTION_CUES_AR = /تعليمات|قرار|موافقة|موافقتنا|رفض|نرفض|تسوية|تعويض|مقترح|عرض|مخالصة|تفويض|يرجى|نرجو|نطلب|مطلوب|يتعين|يجب|تزويد|تزويدنا|موافاتنا|إرسال|إرفاق|تأكيد|تبليغ|إشعار|مهلة|أجل|عاجل|مستعجل|وثائق|مستندات|فواتير|شهادة|تقرير|محضر|نسخة|نسخ|دفع|صرف|تحويل|تعليق|فسخ|إلغاء|إسقاط|انقضاء|عدم/;
const INSTRUCTION_CUES_FR = /\b(instructions?|merci de|veuillez|nous vous prions|nous vous demandons|demande(?:ons)?|decision|refus|rejet|accord|acceptation|indemnisation|offre|transaction|reglement|transmettre|fournir|communiquer|envoyer|adresser|joindre|justificatifs?|pieces?|documents?|confirmer|confirmation|delai|avant le|au plus tard|sous peine|urgent|suspension|resiliation|mainlevee|forclusion|decheance|proceder|verser|payer|regler|notifier|informer|attestation|certificat|facture|rapport|proces-verbal|quittance|jugement|arrets?|condamnation|condamne|victimes?|cheques?|montant|bordereau|sinistre|expertise|assignation|signification|exploit|dommages|interets|police|assure)\b/;

function scoreInstructionSentence(sentence, fromAttachment) {
  const ar = normalizeArabic(sentence);
  const fr = foldLatin(sentence);
  let score = 0;
  if (INSTRUCTION_CUES_AR.test(ar)) score += 2;
  if (INSTRUCTION_CUES_FR.test(fr)) score += 2;
  if (/^(?:يرجى|نرجو|نطلب|مطلوب|تعليمات|قرار|نرفض|نوافق|merci de|veuillez|nous vous prions|nous vous demandons|decision|refus|accord)\b/i.test(sentence)) score += 2;
  if (/\b(avant le|au plus tard|sous peine|delai|dans les|sous \d|avant la fin)\b/.test(fr) || /(?:قبل|خلال|خلال أجل|مهلة|أجل|قبل تاريخ|قبل نهاية)/.test(ar)) score += 1;
  if (fromAttachment) score += 1;
  if (sentence.length < 22 || sentence.length > 260) score -= 2;
  // Skip pure greeting / closing / boilerplate lines.
  if (/^(?:madame|monsieur|bonjour|salutations|cordialement|bien cordialement|nous vous prions d'agreer|veuillez agreer|وتفضلوا|مع فائق|تحية طيبة)/i.test(sentence) && score < 5) score -= 3;
  return score;
}

const BOILERPLATE_LINE = /^(?:veuillez\s+(?:agréer|agreer|bien\s+vouloir\s+agréer|bien\s+vouloir\s+agreer|croire|bien\s+croire|trouver\s+ci[- ]joint)|nous\s+vous\s+prions\s+(?:d'agréer|d'agreer|de\s+bien\s+vouloir\s+agréer|de\s+bien\s+vouloir\s+agreer|de\s+croire|de\s+bien\s+croire)|nous\s+vous\s+en\s+souhaitons\s+bonne\s+réception|nous\s+restons\s+à\s+votre\s+disposition|nous\s+vous\s+remercions\s+par\s+avance|salutations|bien\s+cordialement|cordialement|bonne\s+réception|nous\s+vous\s+prions\s+de\s+recevoir|وتفضلوا|وتفضل\s+بقبول|مع\s+فائق|نشكركم|نبقى\s+رهن\s+إشارتكم|وتقبلوا\s+فائق|تحية\s+طيبة)/i;

function pickInstructionSentences(text, fromAttachment, { max = 4, minScore = 2 } = {}) {
  const seen = new Set();
  const scored = [];
  for (const sentence of toSentences(text)) {
    const clean = sentence.replace(/^[-•*\d.)\s]+/, '').trim();
    if (clean.length < 18 || clean.length > 200) continue;
    if (BOILERPLATE_LINE.test(clean)) continue;
    // Drop OCR/table noise: decorative runs, URLs, e-mails, cover-note filler.
    if (/[-_=~•]{3,}|https?:\/\/|www\.|@[a-z0-9-]+\./i.test(clean)) continue;
    if (/\b(?:veuillez\s+trouver\s+ci[- ]joint|vous\s+prions\s+d'agr[eé]er|prions\s+de\s+bien\s+vouloir\s+(?:agr[eé]er|croire))\b/i.test(foldLatin(clean))) continue;
    const letters = (clean.match(/[\p{L}]/gu) || []).length;
    if (letters < clean.length * 0.45) continue;
    const score = scoreInstructionSentence(clean, fromAttachment);
    if (score < minScore) continue;
    const key = foldLatin(clean).replace(/[^a-z0-9\u0600-\u06FF]/g, '').slice(0, 60);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    scored.push({ text: clean.slice(0, 240), score, index: scored.length });
  }
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.slice(0, max).sort((a, b) => a.index - b.index).map((s) => s.text);
}

/**
 * Pull structured facts (judgment date, references, victims, amount, cheque
 * number) out of attachment text. Client documents such as Atlanta Sanad
 * payment letters or court decisions contain these facts instead of explicit
 * "instructions", and OCR may garble the surrounding prose.
 */
function extractAttachmentFacts(text) {
  const src = String(text || '');
  const facts = [];
  const add = (label, raw) => {
    const v = String(raw || '')
      .replace(/^[\s:;,\-–—•*.]+|[\s:;,\-–—•*]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (v.length < 2 || v.length > 130) return;
    const line = `${label}: ${v}`;
    if (!facts.includes(line)) facts.push(line);
  };

  // Decision / judgment date: "CAUSE DE JUGEMENT DU 02/10/2025".
  const jm = /\b(?:jugement|arr[eê]ts?|d[eé]cisions?|condamnation)\b[^\d\n]{0,24}(\d{2})\s*[\/.\-]\s*(\d{2})\s*[\/.\-]\s*(\d{4})/i.exec(src);
  if (jm && Number(jm[1]) >= 1 && Number(jm[1]) <= 31 && Number(jm[2]) >= 1 && Number(jm[2]) <= 12) {
    add('تاريخ الحكم/القرار', `${jm[1]}/${jm[2]}/${jm[3]}`);
  }

  // Claim / bordereau reference numbers.
  const refRe = /\b(?:n[a-z.°o]{0,3}\s*ref|r[eé]f[eé]rence|ref)\s*[.:\-]?\s*([A-Z0-9][A-Z0-9._\/\-]{3,30})/gi;
  let rm;
  let refCount = 0;
  while (refCount < 2 && (rm = refRe.exec(src))) {
    const val = rm[1].replace(/[._\/\-]+$/, '');
    const digits = (val.match(/\d/g) || []).length;
    if (val.length >= 4 && digits >= 3) {
      add(refCount === 0 ? 'رقم المرجع' : 'مرجع إضافي', val);
      refCount += 1;
    }
  }

  // Victims / insured parties.
  const vm = /\b(?:victimes?|assur[eé]s?|b[eé]n[eé]ficiaires?)\s*[:\-]?\s*([^\n]{3,120})/i.exec(src);
  if (vm) {
    const v = vm[1].split(/\s+(?:nous|ch[eéèê]que|montant|en\s+r[eè]glement|ref|r[eé]f[eé]rence)\b/i)[0];
    add('الأطراف / الضحايا', v);
  }

  // Amount written with thousands separators, e.g. 6.335,86.
  const am = /\b\d{1,3}(?:[.\s]\d{3})+(?:[,.]\d{2})?\b/.exec(src)
    || (/\b(?:montant|r[eè]glement|dirhams?|dhs?)\b/i.test(src) ? /\b\d{3,7}[,.]\d{2}\b/.exec(src) : null);
  if (am) add('المبلغ المذكور', am[0].trim());

  // Cheque number.
  const cm = /\bch[eéèê]que\s*(?:n[°o'’]?\s*[:\-]?)?\s*(\d{5,14})\b/i.exec(src);
  if (cm) add('رقم الشيك', cm[1]);

  return facts;
}

/**
 * Extract actionable instructions from the message body and attachment texts.
 * Attachment instructions are prioritised because clients often put their
 * instructions only inside the attached PDF/Word document.
 */
export function extractInstructions({ body = '', attachmentText = '' } = {}) {
  const fromAttachments = attachmentText ? pickInstructionSentences(attachmentText, true, { max: 5, minScore: 3 }) : [];
  const fromBody = pickInstructionSentences(body || '', false, { max: 3, minScore: 3 });
  const facts = attachmentText ? extractAttachmentFacts(attachmentText) : [];
  const merged = [];
  const seen = new Set();
  for (const s of [...fromAttachments, ...fromBody]) {
    const key = foldLatin(s).replace(/[^a-z0-9\u0600-\u06FF]/g, '').slice(0, 60);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(s);
  }
  // Fallback: if nothing matched cue words, keep sentences that still carry a weak instruction cue.
  if (!fromAttachments.length && !fromBody.length && attachmentText) {
    for (const s of pickInstructionSentences(attachmentText, true, { max: 3, minScore: 2 })) {
      const key = foldLatin(s).replace(/[^a-z0-9\u0600-\u06FF]/g, '').slice(0, 60);
      if (key && !seen.has(key)) { seen.add(key); merged.push(s); }
    }
  }
  // Append structured facts extracted from attachments (amounts, references, victims...).
  for (const fact of facts) {
    if (!merged.includes(fact)) merged.push(fact);
  }
  const limit = 6;
  const items = merged.slice(0, limit);
  return {
    items,
    facts,
    fromAttachments: fromAttachments.length > 0 || facts.length > 0,
    fromBody: fromBody.length > 0,
  };
}

function extractKeyPoints(email, category, deadline, instructions = []) {
  const bullets = String(email.body || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^(\d+[.)\-–]|[-•*])\s+/.test(l))
    .map((l) => l.replace(/^(\d+[.)\-–]|[-•*])\s+/, '').trim())
    .filter((l) => l.length > 8 && l.length < 190)
    .slice(0, 3);
  const points = [];
  for (const tip of instructions || []) {
    if (tip && !points.some((p) => p === tip)) points.push(tip);
    if (points.length >= 3) break;
  }
  if (bullets.length >= 2 && points.length === 0) return bullets;
  if (points.length >= 2) return points.slice(0, 4);
  if (email.claimNumber) points.push(`رقم الملف/المطالبة: ${email.claimNumber}`);
  points.push(`نوع الطلب: ${CATEGORY_LABELS[category]}`);
  if (deadline) points.push(`المهلة المذكورة: ${formatArabicDate(deadline)}`);
  return points.slice(0, 4);
}

const ACTION_BY_CATEGORY = {
  docs: 'تجميع الوثائق المطلوبة ومطابقتها مع الأصل وإرسالها إلى الشركة مع طلب تأكيد الاستلام قبل انتهاء المهلة.',
  info: 'التحقق من المعلومات المطلوبة لدى الموكل وموافاة الشركة بالتوضيحات أو الوثائق المؤيدة في أقرب أجل.',
  instructions: 'عرض التعليمات على الموكل ودراسة أثرها على الملف، ثم إعداد الرد المناسب أو التحفظ الكتابي قبل انتهاء المهلة.',
  appeal: 'إعداد ملف الاستئناف ومذكرة الدفوع وتزويد الشركة بالوثائق المطلوبة وتحديد موعد الجلسة الأولى فور تبليغها.',
};

/** Heuristic, offline analysis used as fallback and when the local engine is active. */
export function analyzeLocally(email) {
  const rawBody = String(email.body || '');
  const attachmentText = String(email.attachmentText || '').trim();
  // Analyse the message and the extracted attachment texts together so that
  // instructions/deadlines written only inside a PDF attachment are captured.
  const work = attachmentText ? { ...email, body: `${rawBody}\n\n${attachmentText}` } : { ...email };
  const deadline = extractDeadline(work);
  const category = detectCategory(work);
  const { priority, priorityReason } = detectPriority(work, category, deadline);
  const company = email.company && email.company !== 'غير محدد' ? email.company : deriveCompany(email.from);
  const claimNumber = extractClaimNumber(work) || email.claimNumber || '';
  const clientName = extractClientName(work);
  const instructionData = extractInstructions({ body: rawBody, attachmentText });
  const instructions = instructionData.items;
  let summary = extractSummary(work);
  const bodyCompact = rawBody.replace(/\s+/g, '');
  const attName = (email.attachments || []).find((a) => a && (a.extractedText || '').trim())?.filename;
  if (attachmentText && bodyCompact.length < 160) {
    if (instructionData.facts.length >= 2) {
      // Scanned/OCR attachment: build a clean readable summary from the extracted facts
      // instead of exposing noisy raw OCR text.
      summary = `${attName ? `حسب مرفق «${attName}»: ` : 'حسب المرفق: '}${instructionData.facts.join('؛ ')}`.slice(0, 700);
    } else {
      // The message body is only a short cover note (or empty): summarise the attachment content instead.
      const attOnlySummary = extractSummary({ ...email, body: attachmentText });
      if (attOnlySummary && attOnlySummary.length >= 25 && attOnlySummary !== 'غير محدد') {
        summary = `${attName ? `حسب مرفق «${attName}»: ` : 'حسب المرفق: '}${attOnlySummary}`.slice(0, 700);
      }
    }
  }
  const instructionsSource = instructionData.fromAttachments && instructionData.fromBody
    ? 'both'
    : instructionData.fromAttachments
      ? 'attachments'
      : instructionData.fromBody
        ? 'message'
        : null;
  return {
    summary,
    category,
    priority,
    priorityReason,
    clientName: clientName !== 'غير محدد' ? clientName : email.clientName || 'غير محدد',
    claimNumber,
    deadline,
    action: ACTION_BY_CATEGORY[category],
    keyPoints: extractKeyPoints({ ...work, claimNumber }, category, deadline, instructions),
    instructions,
    instructionsSource,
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

  const facts = extractAttachmentFacts(text);
  if (facts.length >= 2) {
    return `مرفق «${filename}» (${typeLabel})${ctx}. العناصر البارزة: ${facts.join('؛ ')}`.slice(0, 520);
  }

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

/* ------------------------- French local draft engine ---------------------- */

function cleanFrenchSubject(subject) {
  const cleaned = String(subject || '')
    .replace(/^\s*(?:رد|re|rép|rep|réponse|response|fw|fwd|tr)\s*:\s*/i, '')
    .replace(/^\s*[\[(]?\s*(?:بدون موضوع|sans objet|no subject)\s*[\])]?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

function frenchSignature(config) {
  const configured = String(config?.preferences?.signature || '').trim();
  if (configured && !/[\u0600-\u06FF]/.test(configured)) return configured;
  return 'Me Yahya SADI\nAvocat';
}

function buildLocalDraftFrench(email, config, { tone = 'formal' } = {}) {
  const safeTone = tone in TONES ? tone : 'formal';
  const firm = safeTone === 'firm';
  const concise = safeTone === 'concise';
  const subjectClean = cleanFrenchSubject(email.subject);
  const subject = subjectClean
    ? `Réponse : ${subjectClean}`.slice(0, 300)
    : 'Réponse à votre correspondance';
  const dateText = formatFrenchDate(email.date);
  const claim = email.claimNumber && email.claimNumber !== 'غير محدد' ? email.claimNumber : '';
  const client = email.clientName && email.clientName !== 'غير محدد' && !/[\u0600-\u06FF]/.test(email.clientName) ? email.clientName : '';

  const paragraphs = [];
  paragraphs.push('Madame, Monsieur,');
  let ref = `Nous accusons réception de votre correspondance${dateText ? ` du ${dateText}` : ''}`;
  if (subjectClean) ref += ` relative à « ${subjectClean} »`;
  const link = [];
  if (claim) link.push(`dossier n° ${claim}`);
  if (client) link.push(`concernant ${client}`);
  if (link.length) ref += `, ${link.join(', ')}`;
  ref += '.';
  paragraphs.push(ref);

  switch (email.category) {
    case 'docs':
      paragraphs.push(concise
        ? "Nous procédons actuellement au rassemblement des pièces et documents demandés et vous les transmettrons dans les meilleurs délais."
        : "Nous vous informons que nous procédons actuellement au rassemblement des pièces et documents demandés, et que nous vous les transmettrons dans les meilleurs délais après vérification avec les originaux.");
      if (!concise) paragraphs.push("Nous vous prions de bien vouloir nous confirmer par écrit la réception desdits documents et de nous signaler sans délai toute pièce complémentaire qui vous paraîtrait nécessaire à l'étude du dossier.");
      break;
    case 'info':
      paragraphs.push(concise
        ? "Nous procédons à la vérification des informations demandées et vous communiquerons les précisions utiles dans les plus brefs délais."
        : "Nous vous informons que nous procédons à la vérification des informations demandées auprès de notre client et au vu des pièces du dossier ; nous ne manquerons pas de vous communiquer les précisions ou justificatifs utiles dans les plus brefs délais.");
      if (firm) paragraphs.push("Nous vous prions de bien vouloir formuler par écrit toute demande complémentaire, en précisant son objet et sa justification, et vous rappelons que tout retard dans le traitement du dossier pourrait affecter les droits de notre client.");
      break;
    case 'instructions': {
      const mentionsInstructions = /\binstructions?\b/i.test(foldLatin(`${email.subject || ''}\n${email.body || ''}`));
      if (mentionsInstructions) {
        paragraphs.push(concise
          ? "Nous prenons bonne note de vos instructions et vous informons que notre client en a été informé."
          : "Nous prenons bonne note de vos instructions, dont nous avons informé notre client, et nous vous communiquerons sa position écrite ainsi que les diligences qu'elles impliquent dans les plus brefs délais.");
      } else {
        paragraphs.push(concise
          ? "Nous vous informons que notre client a été informé des éléments communiqués et qu'il vous communiquera sa position dans les plus brefs délais."
          : "Après étude des éléments communiqués, nous vous informerons de la position écrite de notre client ainsi que des diligences qu'elle implique dans les plus brefs délais.");
      }
      if (firm) paragraphs.push("Nous tenons toutefois à rappeler que nous entendons préserver pleinement les droits de notre client et que nous nous réservons le droit d'invoquer tout moyen de droit utile à l'encontre de toute mesure qui y porterait atteinte.");
      break;
    }
    case 'appeal':
      paragraphs.push(concise
        ? "Nous accusons réception de vos instructions aux fins d'appel et préparons le dossier d'appel ainsi que le mémoire au soutien des moyens invoqués."
        : "Nous accusons réception de vos instructions relatives à l'ouverture de la procédure d'appel ; nous préparons actuellement le dossier d'appel et le mémoire au soutien des moyens invoqués devant la Cour d'appel.");
      if (!concise) paragraphs.push("Nous vous communiquerons les pièces requises dans les délais convenus, ainsi que la date de la première audience dès qu'elle sera fixée.");
      break;
    default:
      paragraphs.push("Nous avons pris bonne note de votre correspondance et vous prions de croire que nous mettons tout en œuvre pour lui réserver la suite utile dans les meilleurs délais.");
      break;
  }

  if (email.deadline) {
    const dl = formatFrenchDate(email.deadline);
    if (dl) paragraphs.push(`Nous avons bien noté le délai indiqué et mettons tout en œuvre pour vous faire parvenir les éléments requis avant le ${dl}.`);
  }
  if (firm) {
    paragraphs.push("Nous vous prions de bien vouloir prendre en considération la présente et de nous confirmer par écrit la suite que vous entendez y réserver.");
  } else if (safeTone === 'cooperative') {
    paragraphs.push("Nous vous remercions par avance de votre coopération et restons à votre disposition pour tout renseignement complémentaire.");
  } else {
    paragraphs.push("Nous restons à votre disposition pour tout renseignement complémentaire.");
  }
  paragraphs.push("Veuillez agréer, Madame, Monsieur, l'expression de nos salutations distinguées.");
  paragraphs.push(frenchSignature(config));

  return { subject, body: paragraphs.join('\n\n'), source: 'local', provider: null, language: 'fr' };
}

export function buildLocalDraft(email, config, { tone = 'formal', templateBody = '', language = 'fr' } = {}) {
  if (language === 'ar') return buildLocalDraftArabic(email, config, { tone, templateBody });
  return buildLocalDraftFrench(email, config, { tone });
}

function buildLocalDraftArabic(email, config, { tone = 'formal', templateBody = '' } = {}) {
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
