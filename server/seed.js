import * as XLSX from 'xlsx';
import { saveAttachmentBuffer } from './attachments.js';
import { MODEL_DOC_TEMPLATES } from './modelTemplates.js';

const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

function iso(ms) {
  return new Date(ms).toISOString();
}

/* ------------------------- seed attachment builders ------------------------ */

function escapePdf(text) {
  return String(text).replace(/[^\x20-\x7E]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function buildSimplePdf({ title, subtitle, lines }) {
  let ops = 'BT\n';
  ops += '/F2 19 Tf\n50 790 Td\n(' + escapePdf(title) + ') Tj\n';
  ops += '/F1 11 Tf\n0 -26 Td\n(' + escapePdf(subtitle) + ') Tj\n';
  ops += '0 -38 Td\n';
  for (const line of lines) {
    if (line === '') {
      ops += '0 -12 Td\n';
    } else {
      ops += '/F1 11 Tf\n(' + escapePdf(line) + ') Tj\n0 -18 Td\n';
    }
  }
  ops += 'ET';

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Length ${Buffer.byteLength(ops, 'latin1')} >>\nstream\n${ops}\nendstream`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

function buildInventoryXlsx() {
  const rows = [
    ['نموذج الجرد التقديري للأضرار – المغاربية للتأمين'],
    ['الملف: MAG-INC-2026-88', '', 'الموكل: مؤسسة الرياض', '', 'التاريخ: 2026/12/20'],
    [],
    ['الرقم', 'وصف الأصل المتضرر', 'الكمية', 'القيمة التقديرية (درهم)', 'ملاحظات'],
    [1, 'واجهة المحل واللوحات الإعلانية', 1, 45000, 'مثال توضيحي – يُستبدل بالتقدير الفعلي'],
    [2, 'تجهيزات كهربائية وإضاءة', 1, 28000, 'مثال توضيحي'],
    [3, 'أثاث مكتبي وخزائن', 4, 32000, 'مثال توضيحي'],
    [4, 'بضاعة مخزنة', 1, 115000, 'مثال توضيحي'],
    ['', '', '', '', ''],
    ['', 'المجموع التقديري', '', 220000, ''],
    [],
    ['توقيع الموكل:', '', '', 'تأشيرة الخبير:', ''],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 8 }, { wch: 34 }, { wch: 10 }, { wch: 22 }, { wch: 36 }];
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 4 } },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'الجرد التقديري');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
}

function buildIncidentSvg() {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="880" height="580" viewBox="0 0 880 580">
  <rect width="880" height="580" fill="#fbf8f1"/>
  <rect x="24" y="24" width="832" height="532" rx="18" fill="#ffffff" stroke="#e4dccb" stroke-width="2"/>
  <rect x="24" y="24" width="832" height="78" rx="18" fill="#102638"/>
  <rect x="24" y="72" width="832" height="30" fill="#102638"/>
  <rect x="24" y="102" width="832" height="4" fill="#c8a35d"/>
  <text x="840" y="72" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="25" font-weight="bold" fill="#ffffff">مخطط تقريبي لموقع الحادث</text>
  <text x="52" y="70" text-anchor="start" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#d9b873">مرفق بالملف DOS-2026-4581</text>
  <rect x="42" y="132" width="796" height="392" rx="12" fill="#f4f1e8"/>
  <path d="M42 310 H838" stroke="#8e9aa5" stroke-width="72" fill="none"/>
  <path d="M42 310 H838" stroke="#ffffff" stroke-width="3" stroke-dasharray="22 16" fill="none"/>
  <path d="M448 132 V524" stroke="#8e9aa5" stroke-width="62" fill="none"/>
  <path d="M448 132 V524" stroke="#ffffff" stroke-width="3" stroke-dasharray="18 14" fill="none"/>
  <text x="600" y="300" text-anchor="middle" font-family="Tahoma, Arial, sans-serif" font-size="16" fill="#41505d">شارع الحسن الثاني</text>
  <text x="476" y="480" text-anchor="start" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#41505d">زنقة الأمل</text>
  <rect x="528" y="152" width="250" height="90" rx="10" fill="#e7e1d4" stroke="#c9c0af"/>
  <text x="653" y="203" text-anchor="middle" font-family="Tahoma, Arial, sans-serif" font-size="16" fill="#5d5a52">عمارة سكنية</text>
  <rect x="92" y="374" width="260" height="104" rx="10" fill="#e7e1d4" stroke="#c9c0af"/>
  <text x="222" y="432" text-anchor="middle" font-family="Tahoma, Arial, sans-serif" font-size="16" fill="#5d5a52">محل تجاري</text>
  <g transform="translate(566 338) rotate(-8)">
    <rect x="0" y="0" width="92" height="42" rx="12" fill="#173b52"/>
    <rect x="18" y="-9" width="46" height="16" rx="7" fill="#2b5875"/>
    <circle cx="22" cy="42" r="9" fill="#0c1926"/><circle cx="72" cy="42" r="9" fill="#0c1926"/>
    <text x="46" y="27" text-anchor="middle" font-family="Tahoma, Arial, sans-serif" font-size="11" fill="#ffffff">مركبة الموكلة</text>
  </g>
  <g transform="translate(276 250) rotate(10)">
    <rect x="0" y="0" width="92" height="42" rx="12" fill="#9c3434"/>
    <rect x="18" y="-9" width="46" height="16" rx="7" fill="#bb5555"/>
    <circle cx="22" cy="42" r="9" fill="#0c1926"/><circle cx="72" cy="42" r="9" fill="#0c1926"/>
    <text x="46" y="27" text-anchor="middle" font-family="Tahoma, Arial, sans-serif" font-size="12" fill="#ffffff">المركبة الأخرى</text>
  </g>
  <circle cx="479" cy="306" r="30" fill="none" stroke="#c8a35d" stroke-width="5"/>
  <circle cx="479" cy="306" r="8" fill="#c8a35d"/>
  <rect x="520" y="418" width="268" height="66" rx="10" fill="#ffffff" stroke="#e0d7c6"/>
  <circle cx="756" cy="451" r="9" fill="#c8a35d"/>
  <text x="738" y="458" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#22313e">نقطة الاصطدام – تقاطع الطرق</text>
  <text x="62" y="550" font-family="Tahoma, Arial, sans-serif" font-size="13" fill="#6d7680">وثيقة توضيحية أُعدت لأغراض العرض والتجربة – لوحة قيادة البريد الإلكتروني للبريد القانوني</text>
</svg>`, 'utf8');
}

function buildInspectionSvg() {
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="860" height="560" viewBox="0 0 860 560">
  <rect width="860" height="560" fill="#f8f6f0"/>
  <rect x="22" y="22" width="816" height="516" rx="18" fill="#ffffff" stroke="#e2dac9" stroke-width="2"/>
  <rect x="22" y="22" width="816" height="76" rx="18" fill="#173b52"/>
  <rect x="22" y="68" width="816" height="30" fill="#173b52"/>
  <rect x="22" y="98" width="816" height="4" fill="#c8a35d"/>
  <text x="814" y="70" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="24" font-weight="bold" fill="#ffffff">محضر معاينة مبدئي – بضاعة بحرية</text>
  <text x="52" y="68" text-anchor="start" font-family="Tahoma, Arial, sans-serif" font-size="14" fill="#d9b873">الملف MAR-2026-205</text>
  <text x="816" y="142" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="17" fill="#1c2b38">المعاينة بتاريخ 20 دجنبر 2026 بميناء التفريغ</text>
  <line x1="50" y1="160" x2="810" y2="160" stroke="#ebe4d7" stroke-width="2"/>
  <text x="816" y="200" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="17" font-weight="bold" fill="#173b52">1. حالة الحاويات</text>
  <text x="816" y="230" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#475460">عدد الحاويات المفحوصة: 3 حاويات، منها حاوية واحدة بها أثر تسرب مياه واضح.</text>
  <text x="816" y="278" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="17" font-weight="bold" fill="#173b52">2. وصف البضاعة المتضررة</text>
  <text x="816" y="308" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#475460">تلف جزئي في عبوات كرتونية لمواد غذائية معلبة، مع سلامة الأغلفة الداخلية لبعض العبوات.</text>
  <text x="816" y="356" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="17" font-weight="bold" fill="#173b52">3. ملاحظات المندوب</text>
  <text x="816" y="386" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#475460">يُقترح طلب بوالص الشحن والفواتير التجارية لتحديد القيمة المؤمنة بدقة.</text>
  <rect x="60" y="430" width="740" height="70" rx="12" fill="#fbf7ef" stroke="#eadfc9"/>
  <text x="776" y="471" text-anchor="end" font-family="Tahoma, Arial, sans-serif" font-size="15" fill="#77684b">هذا المستند مرفق تجريبي لأغراض العرض ولا يمثل محضر معاينة حقيقيًا.</text>
  <text x="60" y="522" font-family="Tahoma, Arial, sans-serif" font-size="13" fill="#7d8791">سلامة للتأمين – قسم التأمين البحري</text>
</svg>`, 'utf8');
}

function seedAttachment(emailId, attachmentId, filename, contentType, buffer, summary) {
  const storedName = saveAttachmentBuffer({ emailId, attachmentId, filename, contentType, buffer });
  return {
    id: attachmentId,
    filename,
    size: buffer.length,
    contentType,
    storedName,
    hasContent: Boolean(storedName),
    summary,
    summarySource: 'manual',
    summarizedAt: iso(Date.now()),
  };
}

export function buildSeedDb() {
  const now = Date.now();
  const t = (h) => iso(now - h * HOUR);
  const d = (days) => iso(now + days * DAY);

  const me = [{ name: 'يحيى سعدي', email: 'cabinet@mizan-avocat.example' }];

  const emails = [
    {
      id: 'seed-1',
      source: 'demo',
      messageId: '<seed-1@mizan.local>',
      from: { name: 'نادية بنعلي', email: 'n.benali@wafa-assurance.example', role: 'قسم تسوية المطالبات' },
      to: me,
      subject: 'طلب وثائق إضافية – ملف حادث سير رقم DOS-2026-4581',
      body: `السيد المحامي المحترم،
تحية طيبة وبعد،

في إطار دراسة ملف حادث السير رقم DOS-2026-4581 المتعلق بالموكلة السيدة سعاد بن عمر، نلفت عنايتكم إلى أن الملف لا يزال ناقصًا. يُرجى تزويدنا بالوثائق التالية:

1. نسخة أصلية من محضر الشرطة المتعلق بالحادث.
2. شهادة تسجيل المركبة سارية الصلاحية.
3. الفاتورة الأصلية للإصلاح مع بيان تفصيلي لقطع الغيار.

نحيطكم علمًا بأن المهلة الممنوحة لإتمام الملف تنتهي غدًا، وفي حال عدم التوصل بالوثائق سنضطر إلى تعليق دراسة التعويض.

وتفضلوا بقبول فائق الاحترام،
نادية بنعلي
قسم تسوية المطالبات – الوفاء للتأمين`,
      date: t(2),
      isRead: false,
      openedAt: null,
      isReplied: false,
      category: 'docs',
      priority: 'urgent',
      priorityReason: 'المهلة تنتهي غدًا وتوقف الملف على استلام هذه الوثائق.',
      clientName: 'سعاد بن عمر',
      claimNumber: 'DOS-2026-4581',
      deadline: d(1),
      action: 'تجميع الوثائق الثلاث وإرسالها للشركة مع طلب إشعار كتابي بالاستلام قبل انتهاء المهلة.',
      keyPoints: [
        'ثلاث وثائق مطلوبة: محضر الشرطة، شهادة التسجيل، والفاتورة الأصلية.',
        'تعليق دراسة التعويض عند عدم الاستلام في المهلة.',
      ],
      summary:
        'تطلب شركة الوفاء للتأمين استكمال ملف حادث السير الخاص بالموكلة سعاد بن عمر بإرسال محضر الشرطة وشهادة تسجيل المركبة والفاتورة الأصلية للإصلاح قبل انتهاء المهلة غدًا، وإلا عُلّقت دراسة التعويض.',
      company: 'الوفاء للتأمين',
      attachments: [
        seedAttachment(
          'seed-1', 'seed-1-att-1', 'استمارة_تصريح_بالحادث.pdf', 'application/pdf',
          buildSimplePdf({
            title: 'DECLARATION D\'ACCIDENT - DOSSIER DOS-2026-4581',
            subtitle: 'Document joint a la demande de pieces - Wafa Assurance (version de demonstration)',
            lines: [
              'Assuree : Mme Souad Ben Omar',
              'Vehicule implique : vehicule de tourisme immatricule 12345-A-6',
              'Date de l\'accident : 18/12/2026 a 08h40',
              '',
              '1. Circonstances de l\'accident',
              'La requérante circulait sur la voie principale lorsqu\'un vehicule est survenu',
              'd\'une rue adjacente sans respecter le stop. Le choc a endommage l\'aile avant droite.',
              '',
              '2. Degats constates',
              '- Aile avant droite, pare-chocs avant et phare droit.',
              '- Estimation provisoire du garage : 18 500 MAD.',
              '',
              '3. Constat amiable',
              'Constat signe par les deux conducteurs et transmis a la compagnie.',
              '',
              'Ce document est un exemple cree pour la demonstration de Mizan.',
            ],
          }),
          'استمارة تصريح بالحادث مرسلة من شركة الوفاء للتأمين ضمن طلب استكمال ملف الموكلة سعاد بن عمر. تتضمن بيانات المركبة وتاريخ الحادث وظروفه والأضرار الأولية المقدرة، وتُستعمل كوثيقة مرجعية عند إعداد ملف التعويض.',
        ),
        seedAttachment(
          'seed-1', 'seed-1-att-2', 'مخطط_موقع_الحادث.svg', 'image/svg+xml', buildIncidentSvg(),
          'رسم تخطيطي مبسط لموقع الحادث يبيّن التقاطع، وموقع مركبة الموكلة، والمركبة الأخرى، ونقطة الاصطدام. يساعد على شرح ظروف الحادث وتحديد المسؤولية.',
        ),
      ],
      analysisSource: 'local',
      analyzedAt: t(1.9),
      createdAt: t(1.9),
      updatedAt: t(1.9),
    },
    {
      id: 'seed-2',
      source: 'demo',
      messageId: '<seed-2@mizan.local>',
      from: { name: 'مهدي الشرقاوي', email: 'm.charquaoui@allianz.example', role: 'إدارة المطالبات الكبرى' },
      to: me,
      subject: 'تعليمات بخصوص ملف – مقترح تسوية ودية في الملف AZ-2026-1190',
      body: `الأستاذ المحامي،
تحية طيبة،

في إطار ملف مجموعة الأمل للتجارة رقم AZ-2026-1190، وحرصًا منا على تسوية النزاع ودياً، تقترح شركتنا صرف تعويض إجمالي قدره 85,000 درهم يشمل الضرر المادي والأضرار المهنية، مع استثناء التعويض عن الضرر الأدبي.

نرفق لكم مشروع اتفاقية التسوية. ونرجو موافاتنا بموافقة كتابية من الموكل على هذا المقترح قبل نهاية الأسبوع الجاري حتى يتسنى لنا استصدار الشيك وتسليمه مقابل توقيع الاتفاقية ومخالصة نهائية.

وفي حال عدم التوصل إلى اتفاق، سنواصل إجراءات التقاضي الجارية. ويُشار إلى أن الملف يحمل رقم الملف بالمحكمة: 245/1101/2026 أمام المحكمة الابتدائية بالدار البيضاء.

وتفضلوا بقبول فائق الاحترام،
مهدي الشرقاوي
إدارة المطالبات الكبرى – أليانز للتأمين`,
      date: t(5),
      isRead: true,
      openedAt: t(4),
      isReplied: false,
      category: 'instructions',
      priority: 'high',
      priorityReason: 'قرار الموكل مطلوب قبل نهاية الأسبوع وقد يؤثر على مسار التقاضي.',
      clientName: 'مجموعة الأمل للتجارة',
      claimNumber: 'AZ-2026-1190',
      deadline: d(4),
      action: 'عرض المقترح على الموكل ومناقشة أثره على الدعوى، ثم الحصول على موافقة أو تحفظ كتابي قبل المهلة.',
      keyPoints: [
        'مبلغ التسوية المقترح: 85,000 درهم شامل الضرر المادي والأضرار المهنية.',
        'استثناء التعويض عن الضرر الأدبي من العرض.',
        'الموافقة الكتابية مطلوبة قبل نهاية الأسبوع الجاري.',
      ],
      summary:
        'تقترح أليانز للتأمين تسوية ودية بمبلغ 85,000 درهم لفائدة الموكل مجموعة الأمل للتجارة مقابل تنازل عن الضرر الأدبي، وتطلب موافقة كتابية قبل نهاية الأسبوع مع إمكانية مواصلة التقاضي عند الرفض.',
      company: 'أليانز للتأمين',
      attachments: [
        seedAttachment(
          'seed-2', 'seed-2-att-1', 'مشروع_اتفاقية_تسوية.pdf', 'application/pdf',
          buildSimplePdf({
            title: 'PROJET DE CONVENTION DE TRANSACTION - AZ-2026-1190',
            subtitle: 'Soumis par Allianz Assurance - Document de demonstration',
            lines: [
              'Entre les soussignes :',
              '- Allianz Assurance, representee par M. Mehdi Charquaoui,',
              '- Le groupe Amal Commerce, represente par son conseil.',
              '',
              'Article 1 - Objet',
              'La presente convention a pour objet de regler amiablement le litige objet du',
              'dossier AZ-2026-1190.',
              '',
              'Article 2 - Montant de l\'indemnisation',
              'La compagnie s\'engage a verser un montant global de 85 000 MAD couvrant',
              'le prejudice materiel et le prejudice professionnel.',
              '',
              'Article 3 - Reserve',
              'Le prejudice moral est expressement exclu du present accord.',
              '',
              'Article 4 - Conditions',
              'L\'accord devient definitif apres acceptation ecrite du client et signature',
              'd\'une quittance pour solde de tout compte.',
              '',
              'Ce document est un exemple cree pour la demonstration de Mizan.',
            ],
          }),
          'مشروع اتفاقية تسوية ودية من أليانز للتأمين في الملف AZ-2026-1190. يعرض تعويضًا إجماليًا قدره 85,000 درهم يشمل الضرر المادي والأضرار المهنية، مع استثناء صريح للضرر الأدبي، ويشترط موافقة كتابية ومخالصة نهائية.',
        ),
      ],
      analysisSource: 'local',
      analyzedAt: t(4.8),
      createdAt: t(4.8),
      updatedAt: t(4.8),
    },
    {
      id: 'seed-3',
      source: 'demo',
      messageId: '<seed-3@mizan.local>',
      from: { name: 'ريم القاسمي', email: 'r.kassimi@salama.example', role: 'قسم التأمين على الحياة' },
      to: me,
      subject: 'طلب معلومات حول ملف – وثيقة تأمين على الحياة رقم SAL-VIE-7742',
      body: `حضرة الأستاذ المحامي،
تحية طيبة وبعد،

بخصوص مطالبة ورثة المرحوم الحاج محمد المتعلقة بوثيقة التأمين على الحياة رقم SAL-VIE-7742، نود إعلامكم بأن دراسة الملف بلغت مراحلها الأخيرة.

ينقصنا فقط الوثيقتان التاليتان لاستكمال الإجراءات:
- شهادة الوفاة الأصلية.
- وثيقة حصر الإرث الصادرة عن الجهة المختصة.

نرجو إرسال نسخ واضحة خلال أجل أقصاه أسبوع من تاريخ هذه الرسالة، مع الإشارة إلى رقم الملف في جميع المراسلات.

وتفضلوا بقبول فائق الاحترام،
ريم القاسمي
قسم التأمين على الحياة – سلامة للتأمين`,
      date: t(27),
      isRead: true,
      openedAt: t(26),
      isReplied: false,
      category: 'info',
      priority: 'normal',
      priorityReason: 'الملف في مراحله الأخيرة ولا توجد مهلة عاجلة، لكن التأخير يؤجل صرف التعويض.',
      clientName: 'ورثة المرحوم الحاج محمد',
      claimNumber: 'SAL-VIE-7742',
      deadline: d(7),
      action: 'إرسال شهادة الوفاة الأصلية ووثيقة حصر الإرث بعد مطابقتهما مع الأصل مع الإشارة إلى رقم الملف.',
      keyPoints: [
        'الوثيقتان الناقصتان فقط: شهادة الوفاة الأصلية ووثيقة حصر الإرث.',
        'المهلة الممنوحة أسبوع واحد من تاريخ الرسالة.',
      ],
      summary:
        'تطلب سلامة للتأمين من المكتب موافاتها بشهادة الوفاة الأصلية ووثيقة حصر الإرث الخاصين بورثة المرحوم الحاج محمد خلال أسبوع، مؤكدة أن ملف التأمين على الحياة رقم SAL-VIE-7742 بلغ مراحله الأخيرة.',
      company: 'سلامة للتأمين',
      attachments: [],
      analysisSource: 'local',
      analyzedAt: t(26.8),
      createdAt: t(26.8),
      updatedAt: t(26.8),
    },
    {
      id: 'seed-4',
      source: 'demo',
      messageId: '<seed-4@mizan.local>',
      from: { name: 'عمر الفاسي', email: 'o.fassi@ittihad-assurance.example', role: 'المديرية القانونية' },
      to: me,
      subject: 'فتح مرحلة الاستئناف – الحكم الابتدائي في الملف IT-2026-031',
      body: `الأستاذ المحامي،
تحية طيبة وبعد،

تبلغكم شركة الاتحاد للتأمين أنها قررت الطعن بالاستئناف في الحكم الابتدائي الصادر بتاريخ 18 دجنبر 2026 في الملف عدد IT-2026-031 (رقم الملف بالمحكمة: 2026/1101/6639) أمام محكمة الاستئناف بالدار البيضاء، لفائدة موكلتنا شركة النور للمقاولات.

وعليه، يرجى تزويدنا في أقرب وقت، وعلى ألا يتجاوز 48 ساعة من تاريخ هذه الرسالة، بما يلي:
1. نسخة كاملة من ملف القضية.
2. محضر الجلسة الأخيرة.
3. جميع المراسلات المتبادلة مع المحكمة.

كما نطلب منكم إفادتنا بتاريخ الجلسة الأولى أمام محكمة الاستئناف فور تحديدها، وتضمين مذكرة الاستئناف الدفوع التي أثارها مكتبكم أمام المحكمة الابتدائية.

وتفضلوا بقبول فائق الاحترام،
عمر الفاسي
المديرية القانونية – الاتحاد للتأمين`,
      date: t(31),
      isRead: false,
      openedAt: null,
      isReplied: false,
      category: 'appeal',
      priority: 'urgent',
      priorityReason: 'ميعاد الاستئناف القانوني قريب وتطلب الشركة الملف الكامل خلال 48 ساعة.',
      clientName: 'شركة النور للمقاولات',
      claimNumber: 'IT-2026-031',
      deadline: d(2),
      action: 'إعداد نسخة كاملة من ملف القضية ومحضر الجلسة وإرسالها للشركة خلال المهلة، مع تحديد موعد الجلسة الأولى فور تبليغها.',
      keyPoints: [
        'قرار الشركة الطعن بالاستئناف في الحكم الابتدائي الصادر في 18 دجنبر 2026.',
        'طلب مستعجل: الملف الكامل ومحضر الجلسة خلال 48 ساعة.',
        'إبلاغ الشركة بتاريخ الجلسة الأولى أمام محكمة الاستئناف.',
      ],
      summary:
        'تُعلم الاتحاد للتأمين المكتب بقرارها الاستئناف ضد الحكم الابتدائي الصادر في الملف IT-2026-031 الخاص بشركة النور للمقاولات، وتطلب نسخة كاملة من ملف القضية ومحضر الجلسة الأخيرة خلال 48 ساعة مع تضمين الدفوع السابقة في مذكرة الاستئناف.',
      company: 'الاتحاد للتأمين',
      attachments: [],
      analysisSource: 'local',
      analyzedAt: t(30.7),
      createdAt: t(30.7),
      updatedAt: t(30.7),
    },
    {
      id: 'seed-5',
      source: 'demo',
      messageId: '<seed-5@mizan.local>',
      from: { name: 'سلمى التازي', email: 's.tazi@maghrebia.example', role: 'قسم الأخطار الكبرى' },
      to: me,
      subject: 'طلب وثائق – ملف تعويض عن حريق MAG-INC-2026-88',
      body: `الأستاذ المحامي،
تحية طيبة وبعد،

في إطار تسوية ملف الحريق رقم MAG-INC-2026-88 الخاص بمؤسسة الرياض، نرجو منكم موافاتنا بالوثائق التالية لاستكمال تقييم الأضرار:

- نسخة نهائية من تقرير الخبير المعيّن من طرف شركتنا.
- كشف الجرد التقديري للمحل المتضرر موقعًا من الموكل.

نرفق لكم نموذج الجرد الواجب استعماله. ونشير إلى أن هذه الوثائق ضرورية لإصدار عرض التعويض النهائي.

وتفضلوا بقبول فائق الاحترام،
سلمى التازي
قسم الأخطار الكبرى – المغاربية للتأمين`,
      date: t(49),
      isRead: true,
      openedAt: t(40),
      isReplied: true,
      category: 'docs',
      priority: 'normal',
      priorityReason: 'إجراء روتيني بمهلة أسبوع، دون أثر فوري على حقوق الموكل.',
      clientName: 'مؤسسة الرياض',
      claimNumber: 'MAG-INC-2026-88',
      deadline: d(5),
      action: 'متابعة الخبير للحصول على النسخة النهائية من التقرير، ثم إرساله رفقة كشف الجرد الموقع من الموكل.',
      keyPoints: [
        'المطلوب: تقرير الخبير النهائي وكشف الجرد التقديري موقعًا من الموكل.',
        'الوثائق شرط لإصدار عرض التعويض النهائي.',
      ],
      summary:
        'تطلب المغاربية للتأمين تقرير الخبير النهائي وكشف الجرد التقديري الموقع من الموكل في ملف الحريق MAG-INC-2026-88 الخاص بمؤسسة الرياض، وذلك لإصدار عرض التعويض النهائي.',
      company: 'المغاربية للتأمين',
      attachments: [
        seedAttachment(
          'seed-5', 'seed-5-att-1', 'نموذج_الجرد.xlsx',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buildInventoryXlsx(),
          'نموذج جرد تقديري مرفق من المغاربية للتأمين يتضمن أعمدة: الرقم، وصف الأصل المتضرر، الكمية، القيمة التقديرية بالدرهم، وملاحظات، مع صفوف نموذجية وتوقيع الموكل وتأشيرة الخبير. يُطلب تعبئته وتوقيعه من طرف الموكل.',
        ),
      ],
      analysisSource: 'local',
      analyzedAt: t(48.8),
      createdAt: t(48.8),
      updatedAt: t(40),
    },
    {
      id: 'seed-6',
      source: 'demo',
      messageId: '<seed-6@mizan.local>',
      from: { name: 'يوسف الإدريسي', email: 'y.elidrissi@wafa-assurance.example', role: 'خدمة الزبناء – الأداءات' },
      to: me,
      subject: 'طلب معلومات حول ملف – متابعة صرف التعويض DOS-2026-3210',
      body: `الأستاذ المحامي،
تحية طيبة،

تبعًا لاتفاق التسوية المبرم في ملف الموكل كريم العلوي رقم DOS-2026-3210، نحيطكم علمًا بأن عملية صرف التعويض لا تزال معلقة بسبب عدم تطابق بيانات الحساب البنكي المصرح به.

يرجى موافاتنا بما يلي:
- تأكيد كتابي لبيانات الحساب البنكي (RIB) باسم الموكل.
- نسخة من بطاقة التعريف الوطنية سارية الصلاحية.

بمجرد التوصل بهذه المعلومات، سيتم برمجة التحويل خلال الآجال المعتادة.

وتفضلوا بقبول فائق الاحترام،
يوسف الإدريسي
خدمة الزبناء – الأداءات – الوفاء للتأمين`,
      date: t(74),
      isRead: true,
      openedAt: t(60),
      isReplied: true,
      category: 'info',
      priority: 'low',
      priorityReason: 'لا يوجد ما يستدعي الاستعجال؛ مجرد استكمال معلومات بنكية لبرمجة التحويل.',
      clientName: 'كريم العلوي',
      claimNumber: 'DOS-2026-3210',
      deadline: d(10),
      action: 'التحقق من بيانات الحساب البنكي مع الموكل وإرسال تأكيد كتابي مرفق بنسخة من بطاقة التعريف الوطنية.',
      keyPoints: [
        'سبب تعليق الصرف: عدم تطابق بيانات الحساب البنكي.',
        'المطلوب: تأكيد كتابي لـ RIB ونسخة من بطاقة التعريف الوطنية.',
      ],
      summary:
        'تُعلم الوفاء للتأمين المكتب بتعليق صرف التعويض الخاص بالموكل كريم العلوي بسبب عدم تطابق بيانات الحساب البنكي، وتطلب تأكيدًا كتابيًا لبيانات الحساب ونسخة من بطاقة التعريف الوطنية لبرمجة التحويل.',
      company: 'الوفاء للتأمين',
      attachments: [],
      analysisSource: 'local',
      analyzedAt: t(73.8),
      createdAt: t(73.8),
      updatedAt: t(60),
    },
    {
      id: 'seed-7',
      source: 'demo',
      messageId: '<seed-7@mizan.local>',
      from: { name: 'مهدي الشرقاوي', email: 'm.charquaoui@allianz.example', role: 'إدارة المطالبات الكبرى' },
      to: me,
      subject: 'تعليمات بخصوص ملف – رفض تغطية إصلاحات إضافية AZ-2026-8874',
      body: `الأستاذ المحامي،
تحية طيبة وبعد،

بعد دراسة تقرير الخبرة المتعلق بملف الموكلة ليلى الإدريسي رقم AZ-2026-8874، نحيطكم علمًا بأن شركتنا ترفض تغطية الإصلاحات الإضافية التي طلبها المرآب، والبالغ قيمتها 14,500 درهم، باعتبارها لا تدخل ضمن الأضرار المضمونة بموجب الوثيقة.

نطلب منكم موافاتنا بما يثبت الضرورة الفنية لهذه الإصلاحات، مرفقًا بتقرير خبرة مستقل، قبل تاريخ 28 دجنبر 2026. وفي غياب ذلك، سيتم تثبيت موقف الشركة نهائيًا. ويُتابع الملف أمام المحكمة الابتدائية بالدار البيضاء تحت رقم الملف بالمحكمة: 2026/1102/8874.

وتفضلوا بقبول فائق الاحترام،
مهدي الشرقاوي
إدارة المطالبات الكبرى – أليانز للتأمين`,
      date: t(77),
      isRead: true,
      openedAt: t(70),
      isReplied: false,
      category: 'instructions',
      priority: 'high',
      priorityReason: 'رفض التغطية يمس بمصالح الموكل مباشرة ويتطلب ردًا فنيًا وقانونيًا قبل المهلة.',
      clientName: 'ليلى الإدريسي',
      claimNumber: 'AZ-2026-8874',
      deadline: d(4),
      action: 'طلب تقرير فني مستقل من المرآب يثبت ضرورة الإصلاحات، وإعداد رد قانوني بخصوص نطاق الضمان قبل المهلة.',
      keyPoints: [
        'رفض تغطية إصلاحات إضافية بقيمة 14,500 درهم.',
        'مطلوب تقرير خبرة مستقل يثبت الضرورة الفنية قبل 28 دجنبر 2026.',
        'تثبيت الموقف نهائيًا عند عدم الرد في المهلة.',
      ],
      summary:
        'ترفض أليانز للتأمين تغطية إصلاحات إضافية بقيمة 14,500 درهم في ملف الموكلة ليلى الإدريسي بدعوى خروجها عن نطاق الضمان، وتطالب بتقرير خبرة مستقل يثبت الضرورة الفنية قبل 28 دجنبر 2026 وإلا ثبتت موقفها نهائيًا.',
      company: 'أليانز للتأمين',
      attachments: [],
      analysisSource: 'local',
      analyzedAt: t(76.8),
      createdAt: t(76.8),
      updatedAt: t(70),
    },
    {
      id: 'seed-8',
      source: 'demo',
      messageId: '<seed-8@mizan.local>',
      from: { name: 'ريم القاسمي', email: 'r.kassimi@salama.example', role: 'قسم التأمين البحري' },
      to: me,
      subject: 'طلب وثائق – ملف تأمين بحري MAR-2026-205',
      body: `الأستاذ المحامي،
تحية طيبة وبعد،

في إطار معالجة المطالبة البحرية رقم MAR-2026-205 الخاصة بشركة المتوسط للاستيراد، نرجو تزويدنا بالوثائق التالية:

1. بوالص الشحن الأصلية المتعلقة بالبضاعة المتضررة.
2. الفواتير التجارية الأصلية.
3. محضر المعاينة المنجز من طرف مندوب الشركة بميناء التفريغ.

نؤكد أن هذه الوثائق ضرورية لتحديد قيمة الخسارة قبل عرض التسوية على اللجنة المختصة.

وتفضلوا بقبول فائق الاحترام،
ريم القاسمي
قسم التأمين البحري – سلامة للتأمين`,
      date: t(98),
      isRead: false,
      openedAt: null,
      isReplied: false,
      category: 'docs',
      priority: 'normal',
      priorityReason: 'الطلب مهم لتقدير قيمة الخسارة، لكن المهلة تسمح بالمعالجة خلال الأسبوع.',
      clientName: 'شركة المتوسط للاستيراد',
      claimNumber: 'MAR-2026-205',
      deadline: d(8),
      action: 'تجميع بوالص الشحن والفواتير التجارية الأصلية ومحضر المعاينة وإرسالها للشركة خلال المهلة.',
      keyPoints: [
        'ثلاث وثائق مطلوبة: بوالص الشحن، الفواتير التجارية، ومحضر المعاينة.',
        'الغاية: تحديد قيمة الخسارة قبل عرض التسوية على اللجنة المختصة.',
      ],
      summary:
        'تطلب سلامة للتأمين بوالص الشحن والفواتير التجارية الأصلية ومحضر المعاينة الخاص بالبضاعة المتضررة في الملف البحري MAR-2026-205 الخاص بشركة المتوسط للاستيراد، لتحديد قيمة الخسارة قبل عرض التسوية.',
      company: 'سلامة للتأمين',
      attachments: [
        seedAttachment(
          'seed-8', 'seed-8-att-1', 'محضر_المعاينة_المبدئي.svg', 'image/svg+xml', buildInspectionSvg(),
          'محضر معاينة مبدئي مرفق من سلامة للتأمين يلخص حالة الحاويات والبضاعة المتضررة وملاحظات مندوب الشركة، ويوصي بطلب بوالص الشحن والفواتير التجارية لتحديد القيمة المؤمنة.',
        ),
      ],
      analysisSource: 'local',
      analyzedAt: t(97.7),
      createdAt: t(97.7),
      updatedAt: t(97.7),
    },
  ];

  const demoMeta = { mailboxId: 'demo', mailboxEmail: 'demo@mizan.local', mailboxLabel: 'العرض التجريبي' };
  for (const email of emails) Object.assign(email, demoMeta);

  const modelDocTemplates = MODEL_DOC_TEMPLATES.map((tpl, i) => ({
    ...tpl,
    createdAt: t(24 * (30 + i)),
    updatedAt: t(24 * (30 + i)),
  }));

  const templates = [
    ...modelDocTemplates,
    {
      id: 'tpl-docs-ack',
      name: 'إشعار باستلام طلب الوثائق',
      category: 'docs',
      subject: 'إشعار باستلام طلبكم – الملف {{claim_number}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نحيطكم علمًا بأننا توصلنا بطلب الوثائق الإضافية وجارٍ تجميعها من طرف المكتب.

وسنوافيكم بالوثائق المطلوبة في أقرب أجل ممكن، مع الحرص على إرسالها كاملة ومطابقة للأصول. ونرجو في المقابل تأكيد استلام هذه الرسالة كتابيًا.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 20),
      updatedAt: t(24 * 20),
    },
    {
      id: 'tpl-docs-send',
      name: 'إرسال الوثائق المطلوبة',
      category: 'docs',
      subject: 'إرسال الوثائق المطلوبة – الملف {{claim_number}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نرفق لكم طيه الوثائق المطلوبة لاستكمال دراسة الملف.

نرجو التكرم بتأكيد استلامها كتابيًا وموافاتنا بأي ملاحظة أو وثيقة إضافية ترونها ضرورية، مع إشعارنا بما يتخذ من إجراءات في الآجال القريبة.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 18),
      updatedAt: t(24 * 18),
    },
    {
      id: 'tpl-info-file',
      name: 'طلب توضيحات حول ملف',
      category: 'info',
      subject: 'توضيح بشأن الملف {{claim_number}} – {{client_name}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص طلب المعلومات المتعلق بالملف رقم {{claim_number}} الخاص بالموكل(ة) {{client_name}}، نفيدكم بأننا بصدد التحقق من المعطيات المطلوبة لدى الموكل(ة) وفي ضوء وثائق الملف.

وسنوافيكم بالتوضيحات الكاملة والوثائق ذات الصلة في أقرب وقت ممكن. وفي حال كانت لكم حاجة إلى معلومة محددة قبل ذلك، نرجو الإشارة إليها صراحة في مراسلتكم القادمة.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 16),
      updatedAt: t(24 * 16),
    },
    {
      id: 'tpl-info-bank',
      name: 'تأكيد بيانات الحساب البنكي',
      category: 'info',
      subject: 'تأكيد بيانات الحساب البنكي – الملف {{claim_number}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نؤكد لكم طيه بيانات الحساب البنكي الصحيحة الخاصة بالموكل(ة) كما هي مثبتة في الوثائق المرفقة.

نرجو التكرم بمراجعة البيانات وموافاتنا بما يفيد برمجة التحويل في أقرب أجل، مع إشعارنا بأي اختلاف قد يظهر لديكم قبل تنفيذ العملية.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 14),
      updatedAt: t(24 * 14),
    },
    {
      id: 'tpl-instructions-ack',
      name: 'تأكيد استلام تعليمات الشركة',
      category: 'instructions',
      subject: 'تأكيد استلام التعليمات – الملف {{claim_number}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى تعليماتكم بخصوص الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نؤكد لكم توصلنا بها ونحيطكم علمًا بأننا أطلعنا الموكل(ة) على مضمونها.

وسنوافيكم بموقف الموكل(ة) الكتابي وما يتطلبه ذلك من وثائق أو إجراءات في أقرب أجل ممكن، مع التزامنا بمراعاة الآجال المحددة في تعليماتكم.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 12),
      updatedAt: t(24 * 12),
    },
    {
      id: 'tpl-instructions-object',
      name: 'تحفظ على تعليمات أو رفض تغطية',
      category: 'instructions',
      subject: 'تحفظ على مضمون تعليماتكم – الملف {{claim_number}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نسجل تحفظنا على الموقف الذي تضمنته، ونرى أنه لا يستند إلى ما يقتضيه نطاق الضمان ومقتضيات حسن النية التعاقدية.

وعليه، نطلب منكم موافاتنا بالأساس القانوني والتعاقدي المعتمد في تقييمكم، وبنسخة من جميع عناصر الخبرة أو التقارير التي بُني عليها الموقف، وذلك في أقرب أجل. ونحتفظ بكافة حقوق الموكل(ة) في اللجوء إلى الطرق القانونية المقررة.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 10),
      updatedAt: t(24 * 10),
    },
    {
      id: 'tpl-appeal-ack',
      name: 'تأكيد استلام تعليمات الاستئناف',
      category: 'appeal',
      subject: 'استئناف الملف {{claim_number}} – تأكيد استلام التعليمات',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص فتح مرحلة الاستئناف في الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نؤكد لكم توصلنا بتعليمات الشركة وشرعنا في إعداد ملف الاستئناف ومذكرة الدفوع.

وسنوافيكم بنسخة كاملة من ملف القضية ومحضر الجلسة الأخيرة وفق الآجال المتفق عليها، كما سنوافيكم بتاريخ الجلسة الأولى أمام محكمة الاستئناف فور تحديدها. ونرجو موافاتنا بأي وثائق أو ملاحظات ترونها ضرورية لمذكرة الاستئناف.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 8),
      updatedAt: t(24 * 8),
    },
    {
      id: 'tpl-appeal-file',
      name: 'إرسال ملف الاستئناف',
      category: 'appeal',
      subject: 'إرسال ملف الاستئناف – الملف {{claim_number}}',
      body: `السيد(ة) {{sender_name}} المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى تعليماتكم بفتح مرحلة الاستئناف في الملف رقم {{claim_number}} المتعلق بالموكل(ة) {{client_name}}، نرفق لكم طيه نسخة كاملة من ملف القضية ومحضر الجلسة الأخيرة والوثائق المؤيدة للدفوع.

نرجو التكرم بدراسة الوثائق وموافاتنا بأي ملاحظات قبل إيداع المذكرة، مع إشعارنا بكل إجراء أو جلسة تهم سير الاستئناف.

وتفضلوا بقبول فائق الاحترام،
{{signature}}`,
      createdAt: t(24 * 6),
      updatedAt: t(24 * 6),
    },
  ];

  const archive = [
    {
      id: 'arc-seed-1',
      emailId: null,
      to: 'sinistres@wafa-assurance.example',
      toName: 'قسم تسوية المطالبات – الوفاء للتأمين',
      subject: 'إرسال الوثائق المطلوبة – الملف DOS-2026-4420',
      body: `السيد(ة) المحترم(ة)،
تحية طيبة وبعد،

إشارة إلى رسالتكم بخصوص الملف رقم DOS-2026-4420، نرفق لكم طيه الوثائق المطلوبة لاستكمال دراسة الملف، والمتمثلة في محضر المعاينة وتقرير الخبير والفواتير المؤيدة.

نرجو التكرم بتأكيد الاستلام وموافاتنا بأي ملاحظة قبل اتخاذ أي إجراء.

وتفضلوا بقبول فائق الاحترام،
يحيى سعدي
محامٍ – قانون التأمين`,
      category: 'docs',
      company: 'الوفاء للتأمين',
      kind: 'reply',
      sent: true,
      delivery: 'demo',
      createdAt: t(24 * 5),
    },
    {
      id: 'arc-seed-2',
      emailId: null,
      to: 'm.charquaoui@allianz.example',
      toName: 'مهدي الشرقاوي – أليانز للتأمين',
      subject: 'تأكيد استلام التعليمات – الملف AZ-2025-0912',
      body: `الأستاذ المحترم،
تحية طيبة وبعد،

إشارة إلى تعليماتكم بخصوص الملف رقم AZ-2025-0912، نؤكد لكم توصلنا بها ونحيطكم علمًا بأننا أطلعنا الموكل على مضمونها وسنوافيكم بموقفه الكتابي في أقرب أجل.

وتفضلوا بقبول فائق الاحترام،
يحيى سعدي
محامٍ – قانون التأمين`,
      category: 'instructions',
      company: 'أليانز للتأمين',
      kind: 'reply',
      sent: true,
      delivery: 'demo',
      createdAt: t(24 * 12),
    },
    {
      id: 'arc-seed-3',
      emailId: null,
      to: 'r.kassimi@salama.example',
      toName: 'ريم القاسمي – سلامة للتأمين',
      subject: 'توضيح بشأن الملف SAL-VIE-7540',
      body: `السيدة المحترمة،
تحية طيبة وبعد،

إشارة إلى طلبكم المعلومات حول الملف رقم SAL-VIE-7540، نفيدكم بأننا بصدد استكمال الوثائق المطلوبة لدى الورثة وسنوافيكم بها فور توصلنا بها.

وتفضلوا بقبول فائق الاحترام،
يحيى سعدي
محامٍ – قانون التأمين`,
      category: 'info',
      company: 'سلامة للتأمين',
      kind: 'draft',
      sent: false,
      delivery: 'archive',
      createdAt: t(24 * 1.5),
    },
  ];

  // Clean build: no demo emails/archive/personal data. Templates are kept.
  return { emails: [], templates, archive: [], meta: { seededAt: iso(now), version: 1 } };
}
