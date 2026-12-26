# Boite Mail (Gestion Boite Mail)

تطبيق سطح مكتب لإدارة البريد القانوني (Gmail) بواجهة عربية، مع تصنيف الرسائل، التنبيهات، القوالب، وربط واتساب.

## التحميل والتثبيت (Windows)

- حمّل آخر نسخة جاهزة من صفحة الإصدارات:
  https://github.com/Ahbibi-root/boitemail/releases/latest
- ثبّت الملف `Boite-Mail-Setup-*.exe`.
- لا يحتاج Node.js على جهاز المستخدم.

> ملاحظة: الملف غير موقّع رقمياً حالياً، لذلك قد يظهر تحذير SmartScreen (More info → Run anyway).

## أول تشغيل (مهم)

1. افتح التطبيق وأنشئ **حساب المسؤول** (الاسم، البريد الإلكتروني، رقم واتساب، كلمة المرور).
2. من الإعدادات:
   - أضف حساب Gmail (بريد + كلمة مرور تطبيق App Password).
   - اضبط واتساب (الرقم يُؤخذ تلقائياً من ملف المستخدم عند أول إعداد).
3. يمكن إنشاء حسابات لمستخدمين آخرين؛ تبقى **معلّقة** حتى يصادق عليها المسؤول من تبويب "المستخدمون" داخل الإعدادات.

## ربط Gmail عبر Google OAuth 2.0 (بدون كلمة مرور تطبيق)

يمكن ربط علب Gmail عبر **تسجيل الدخول بحساب Google** دون تفعيل التحقق بخطوتين ودون إنشاء App Password:

1. أنشئ OAuth Client من Google Cloud Console (مرة واحدة):
   - من **APIs & Services → Credentials** أنشئ **OAuth client ID** من نوع **Desktop app** (أو Web application مع إضافة Redirect URI الظاهر في التطبيق).
   - من **OAuth consent screen** أضف بريد Gmail الذي ستستخدمه ضمن Test users (أو انشر التطبيق Publish app)، وتأكد من السماح بالنطاق `https://mail.google.com/`.
2. في التطبيق: **الإعدادات → علب Gmail → إعداد الربط عبر Google**، الصق **Client ID** و**Client Secret** ثم احفظ.
3. أضف علبة Gmail واختر **تسجيل الدخول عبر Google (OAuth)**، أو استخدم زر الربط عبر Google في قائمة العلبة الحالية.
4. سيُفتح المتصفح لتسجيل الدخول والموافقة؛ بعدها تعود العلبة مربوطة تلقائياً وتُجدَّد رموز الدخول محلياً.

> ملاحظة: في وضع Testing قد تنتهي صلاحية الربط بعد 7 أيام؛ اضغط **Publish app** في Google Cloud لتفادي ذلك. تبقى كلمة مرور التطبيق (App Password) مدعومة كخيار بديل.

## المزامنة والحذف

- المزامنة تجلب الرسائل من Gmail.
- زر **حذف** داخل الواجهة يحذف الرسالة من التطبيق فقط ولا يحذفها من Gmail، ولن تُعاد مزامنتها مرة أخرى.

## المصادقة المركزية عبر Supabase (اختياري لكنه موصى به)

لتفعيل المصادقة والموافقة على المستخدمين عبر الإنترنت:

1. أنشئ مشروعاً في Supabase.
2. نفّذ ملف `supabase/schema.sql` في SQL Editor.
3. من Settings → API خذ `Project URL` و `anon public key`.
4. في التطبيق (حساب المسؤول) افتح: الإعدادات → المستخدمون → ربط Supabase وأدخل:
   - Supabase URL
   - Anon Key
   - بريد المسؤول
5. (اختياري) لتفعيل "المتابعة بحساب Google":
   - فعّل Google Provider في Supabase Auth.
   - أضف Redirect URL: `http://127.0.0.1:8787/api/auth/callback`

بدون Supabase يعمل التطبيق بوضع محلي (حسابات محلية على نفس الجهاز).

## أين تُحفظ البيانات

- بيانات التطبيق (قاعدة البيانات، الإعدادات، الجلسات، المرفقات): `%APPDATA%\BoiteMail\data`
- السجل: `%APPDATA%\BoiteMail\main.log`
- حذف/تحديث التطبيق لا يحذف هذه البيانات.

## التطوير

```bash
npm install
npm run dev      # واجهة + خادم
npm run build
npm run start:desktop
```

## بناء ملف EXE

```bash
npm run build:exe
```

الناتج: `release/Boite-Mail-Setup-<version>.exe`

## الأمان

- لا ترفع `server/data/` أو `.env` أو مفاتيح API إلى GitHub.
- الأسرار (كلمات مرور Gmail/مفاتيح AI/واتساب) تُحفظ محلياً في `%APPDATA%\BoiteMail\data`.
