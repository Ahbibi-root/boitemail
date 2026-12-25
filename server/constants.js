export const CATEGORY_LABELS = {
  docs: 'طلب وثائق',
  info: 'طلب معلومات حول ملف',
  instructions: 'تعليمات بخصوص ملف',
  appeal: 'فتح مرحلة الاستئناف',
  status: 'متابعة ووضعية الملف',
  execution: 'تنفيذ وتبليغ',
  expertise: 'خبرة ومعاينة',
  admin: 'إداري ومراسلات عامة',
};

export const PRIORITY_LABELS = {
  urgent: 'عاجل',
  high: 'مرتفع',
  normal: 'عادي',
  low: 'منخفض',
};

export const PRIORITY_SLA = {
  urgent: 'رد خلال 24 ساعة',
  high: 'رد خلال 48 ساعة',
  normal: 'رد خلال 5 أيام',
  low: 'للاطلاع – دون استعجال',
};

export const TONES = {
  formal: 'رسمي متوازن',
  firm: 'حازم ومهني',
  concise: 'موجز ومباشر',
  cooperative: 'تعاوني',
};




export const CATEGORY_IDS = Object.keys(CATEGORY_LABELS);
export const PRIORITY_IDS = Object.keys(PRIORITY_LABELS);
export const TONE_IDS = Object.keys(TONES);
