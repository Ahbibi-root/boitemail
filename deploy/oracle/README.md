# نشر Boite Mail على Oracle Cloud Always Free

هذا الدليل يشغّل التطبيق **24/7** على خادم Oracle Cloud المجاني، مع **حفظ دائم لكل الإعدادات**:
كلمة مرور تطبيق Gmail، مفاتيح الذكاء الاصطناعي، قاعدة البيانات، المرفقات، جلسة واتساب المرتبط (QR)، وكلمة مرور الدخول.

كل هذه الملفات تعيش داخل مجلد واحد على الخادم هو:

```
/opt/boitemail/data  →  يُركَّب داخل الحاوية على /app/server/data
```

لذلك إعادة تشغيل الخادم أو تحديث التطبيق أو إعادة بناء الحاوية **لا تمحو أي إعداد** ولن تحتاج لإدخال بيانات Gmail أو مسح QR من جديد.

---

## 1) إنشاء الخادم المجاني في Oracle Cloud

1. سجّل الدخول إلى [Oracle Cloud](https://cloud.oracle.com) (الحساب المجاني يحتاج بطاقة بنكية للتحقق فقط، لا يُخصم منها شيء ما دمت داخل حدود Always Free).
2. **Compute → Instances → Create instance**:
   - **Name:** `boitemail`
   - **Image:** Canonical Ubuntu 24.04 (أو 22.04)
   - **Shape:** اختر `VM.Standard.A1.Flex` (Ampere ARM — مجاني حتى 4 OCPU / 24GB) إن توفر، أو `VM.Standard.E2.1.Micro` (AMD — مجاني دائمًا، 1GB RAM).
   - **Networking:** أنشئ VCN جديدة مع public subnet و **Assign a public IPv4 address**.
   - **SSH keys:** اختر **Generate a key pair for me** ونزّل الملف الخاص (`ssh-key-....key`)، أو ألصق مفتاحك العام.
   - **Boot volume:** 50GB (المجاني يسمح حتى 200GB).
3. اضغط **Create** وانتظر حتى تصبح الحالة **Running**، ثم انسخ **Public IP address**.
4. افتح المنافذ في جدار Oracle السحابي:
   - **Networking → VCN → Subnets → subnet → Security List → Add Ingress Rules**
   - أضف قاعدتين:
     - Source CIDR: `0.0.0.0/0` — IP Protocol: `TCP` — Destination Port Range: `80`
     - Source CIDR: `0.0.0.0/0` — IP Protocol: `TCP` — Destination Port Range: `443`
   - لا تحذف قاعدة SSH (22).

> إن لم تفتح 80/443 في Security List سيعمل الخادم لكن الرابط العام لن يفتح.

---

## 2) النشر من حاسوبك (Windows)

من PowerShell داخل مجلد المشروع:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\SADI\Desktop\Gestion-Boite-Mail\deploy\oracle\deploy-from-windows.ps1" `
  -ServerIp "PUBLIC_IP" `
  -KeyPath "C:\Users\SADI\Downloads\ssh-key-....key" `
  -MigrateData -StopLocal
```

ماذا يفعل السكربت؟
- يوقف التطبيق والنفق المحليين (مع `-StopLocal`) لتفادي إرسال إشعارات مزدوجة.
- يرفع كود التطبيق فقط (بدون أي أسرار) إلى الخادم.
- يثبّت Docker و Compose و 2GB Swap ويفتح 80/443 على جدار Ubuntu.
- ينسخ بياناتك الحالية (الإعدادات، Gmail، جلسة واتساب، المرفقات، قاعدة البيانات) إلى `/opt/boitemail/data`.
- يبني الحاوية ويشغّل التطبيق + Caddy (HTTPS تلقائي بشهادة Let's Encrypt).
- يطبع الرابط النهائي: `https://boitemail.<IP-بشرطات>.sslip.io` مثال: `https://boitemail.130-61-10-20.sslip.io`.

> **أول نشر** استعمل `-MigrateData` حتى تنتقل إعداداتك الحالية كما هي (حسابات Gmail وكلمات مرور التطبيقات، مفاتيح AI، إعدادات واتساب، جلسة واتساب المرتبط، الرسائل والمرفقات، وكلمة المرور). بعد ذلك لن تحتاج لإدخال أي شيء من جديد.

> إن نشرت **بدون** `-MigrateData` (خادم فارغ) يولّد السكربت كلمة مرور قوية تلقائيًا بدل الافتراضية `sadiyahya` ويطبعها لك.

نطاق `sslip.io` مجاني ولا يحتاج تسجيل؛ يشير تلقائيًا إلى عنوان IP الخادم.

بعد أول نشر، للاحتفاظ بالبيانات الموجودة على الخادم عند تحديث الكود **لا تستعمل `-MigrateData` مرة أخرى**:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "...\deploy-from-windows.ps1" -ServerIp "PUBLIC_IP" -KeyPath "...\key"
```

---

## 3) حفظ الإعدادات — ماذا يُحفظ وأين؟

| الملف/المجلد داخل `/opt/boitemail/data` | المحتوى |
|---|---|
| `config.json` | علب Gmail وكلمات مرور التطبيقات، مفاتيح AI، إعدادات واتساب |
| `db.json` | كل الرسائل، التحليلات، الملاحظات، سجل الإشعارات، القوالب |
| `attachments/` | مرفقات البريد |
| `whatsapp-linked/` | جلسة واتساب المرتبط (لا تحتاج مسح QR مرة أخرى) |
| `password.txt` | كلمة مرور الدخول |
| `.session-secret` | مفتاح توقيع الجلسات |

- الحاوية تعمل بـ `restart: unless-stopped` و Docker يقلع تلقائيًا مع الخادم.
- **نسخ احتياطي يومي تلقائي** الساعة 03:15 إلى `/opt/boitemail/backups` مع الاحتفاظ بآخر 14 يومًا.
- تأكد من سحب النسخ الاحتياطية خارج الخادم من حين لآخر:

```powershell
scp -i "C:\path\key.key" ubuntu@PUBLIC_IP:/opt/boitemail/backups/boitemail-data-*.tar.gz .
```

### استعادة نسخة احتياطية

```bash
sudo docker compose -f /opt/boitemail/docker-compose.yml stop app
sudo tar -xzf /opt/boitemail/backups/boitemail-data-YYYYMMDD-HHMMSS.tar.gz -C /opt/boitemail/data
sudo chown -R 1000:1000 /opt/boitemail/data
sudo docker compose -f /opt/boitemail/docker-compose.yml start app
```

---

## 4) أوامر مفيدة على الخادم

```bash
# الحالة
sudo docker compose -f /opt/boitemail/docker-compose.yml ps

# السجلات
sudo docker compose -f /opt/boitemail/docker-compose.yml logs -f --tail=100

# إعادة التشغيل بعد تعديل الإعدادات من الواجهة (اختياري)
sudo docker compose -f /opt/boitemail/docker-compose.yml restart app

# نسخة احتياطية يدوية
sudo /opt/boitemail/backup.sh
```

## ملاحظات

- **نطاق ثابت:** رابط `sslip.io` مرتبط بعنوان IP العام. إن أعدت إنشاء الخادم أو تغيّر الـ IP يتغيّر الرابط؛ لحجز IP دائم استعمل *Reserved Public IP* من Oracle (مجاني أثناء ربطه بالخادم).
- **حدود Always Free:** لا تتجاوز حصة Always Free (مثلًا 4 OCPU / 24GB ARM أو 2 خوادم AMD Micro). لا تفعّل خيارات مدفوعة.
- **بعد نجاح النشر:** أوقف التشغيل المحلي (`ouvrir-en-ligne.cmd`) حتى لا يعمل مصدرا إشعارات واتساب في نفس الوقت.
- **الأمان:** كلمة مرور الدخول محفوظة في `/opt/boitemail/data/password.txt`؛ غيّرها بتعديل الملف ثم `docker compose restart app` إن أردت.
