import type { CategoryId, PriorityId, ToneId } from './types';

export const CATEGORY_LABELS: Record<CategoryId, string> = {
  docs: 'طلب وثائق',
  info: 'طلب معلومات حول ملف',
  instructions: 'تعليمات بخصوص ملف',
  appeal: 'فتح مرحلة الاستئناف',
  status: 'متابعة ووضعية الملف',
  execution: 'تنفيذ وتبليغ',
  expertise: 'خبرة ومعاينة',
  admin: 'إداري ومراسلات عامة',
};

export const CATEGORY_SHORT: Record<CategoryId, string> = {
  docs: 'وثائق',
  info: 'معلومات',
  instructions: 'تعليمات',
  appeal: 'استئناف',
  status: 'متابعة',
  execution: 'تنفيذ',
  expertise: 'خبرة',
  admin: 'إداري',
};

export const CATEGORY_ORDER: CategoryId[] = [
  'docs',
  'info',
  'instructions',
  'appeal',
  'status',
  'execution',
  'expertise',
  'admin',
];

export const PRIORITY_LABELS: Record<PriorityId, string> = {
  urgent: 'عاجل',
  high: 'مرتفع',
  normal: 'عادي',
  low: 'منخفض',
};

export const PRIORITY_ORDER: PriorityId[] = ['urgent', 'high', 'normal', 'low'];

export const PRIORITY_SLA: Record<PriorityId, string> = {
  urgent: 'رد خلال 24 ساعة',
  high: 'رد خلال 48 ساعة',
  normal: 'رد خلال 5 أيام',
  low: 'للاطلاع – دون استعجال',
};

export const TONE_LABELS: Record<ToneId, string> = {
  formal: 'رسمي متوازن',
  firm: 'حازم ومهني',
  concise: 'موجز ومباشر',
  cooperative: 'تعاوني',
};

export const TONE_ORDER: ToneId[] = ['formal', 'firm', 'concise', 'cooperative'];

export const TEMPLATE_VARIABLES: Array<{ token: string; desc: string }> = [
  { token: '{{company}}', desc: 'شركة التأمين' },
  { token: '{{sender_name}}', desc: 'اسم مرسل الرسالة' },
  { token: '{{client_name}}', desc: 'اسم الموكل' },
  { token: '{{claim_number}}', desc: 'رقم الملف / المطالبة' },
  { token: '{{category}}', desc: 'تصنيف الطلب' },
  { token: '{{priority}}', desc: 'درجة الأولوية' },
  { token: '{{subject}}', desc: 'موضوع الرسالة الواردة' },
  { token: '{{date}}', desc: 'تاريخ الرسالة' },
  { token: '{{signature}}', desc: 'التوقيع المحفوظ في الإعدادات' },
  { token: '{{lawyer_name}}', desc: 'اسم المحامي' },
];

export const GMAIL_APP_PASSWORD_URL = 'https://myaccount.google.com/apppasswords';
export const GMAIL_IMAP_HELP = 'https://support.google.com/mail/answer/7126229';

export const WHATSAPP_PROVIDER_LABELS: Record<string, string> = {
  auto: 'تلقائي (أفضل قناة مضبوطة)',
  desktop: 'تطبيق واتساب المثبت على الجهاز (WhatsApp Desktop)',
  linked: 'WhatsApp المرتبط (QR — مجاني وتلقائي 100%)',
  simulation: 'محاكاة داخلية فقط',
  callmebot: 'CallMeBot (واتساب شخصي – مجاني)',
  ultramsg: 'UltraMsg',
  meta: 'WhatsApp Cloud API (Meta)',
  webhook: 'Webhook مخصص',
};

export const WHATSAPP_PROVIDER_HINTS: Record<string, string> = {
  auto: 'يختار المنصة أول قناة مكتملة الإعداد تلقائيًا. إن لم تضبط أي قناة يعمل وضع المحاكاة وتسجيل التنبيهات داخل التطبيق.',
  simulation: 'لا يُرسل أي شيء إلى واتساب؛ تُسجَّل التنبيهات في سجل الإشعارات داخل التطبيق فقط.',
  desktop: 'يفتح تطبيق واتساب المثبت على هذا الجهاز (WhatsApp Desktop) برسالة الإشعار جاهزة — يكفي الضغط على زر الإرسال. لا يحتاج أي حساب أو مفتاح إضافي.',
  linked: 'الحل المجاني الكامل: اربط واتساب بمسح رمز QR مرة واحدة من هاتفك (واتساب ← الأجهزة المرتبطة ← ربط جهاز)، وبعدها تُرسل الإشعارات تلقائيًا 100% من رقمك مباشرة دون أي خدمة خارجية أو مفتاح API.',
  callmebot: 'أرسل من هاتفك رسالة واتساب إلى الرقم ‎+34 644 51 95 23 نصها: I allow callmebot to send me messages — ستصلك بعدها API Key.',
  ultramsg: 'أنشئ نسخة (Instance) في لوحة UltraMsg ثم انسخ Instance ID والـ Token.',
  meta: 'أنشئ تطبيق WhatsApp Business على Meta for Developers واحصل على Access Token دائم و Phone Number ID. الإرسال النصي الحر متاح خلال نافذة 24 ساعة من آخر رسالة للمستلم.',
  webhook: 'يرسل الطلب على شكل JSON: { event, to, phone, message } إلى عنوان HTTPS (n8n، Make، Evolution API...).',
};

export const WHATSAPP_CHANNEL_LABELS: Record<string, string> = {
  linked: 'WhatsApp المرتبط (QR)',
  desktop: 'تطبيق WhatsApp Desktop',
  callmebot: 'CallMeBot (واتساب شخصي)',
  ultramsg: 'UltraMsg',
  meta: 'WhatsApp Cloud API (Meta)',
  webhook: 'Webhook مخصص',
  simulation: 'محاكاة داخلية',
};





export const DELIVERY_LABELS: Record<string, string> = {
  smtp: 'أُرسلت عبر Gmail',
  demo: 'وضع تجريبي (لم تُرسل فعليًا)',
  archive: 'محفوظة في الأرشيف',
};
