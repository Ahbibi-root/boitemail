import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2, LockKeyhole, Scale } from 'lucide-react';
import { api } from '../api';

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setError('أدخل كلمة المرور للمتابعة.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.login(password);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تسجيل الدخول.');
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <div className="login-glow login-glow-a" />
      <div className="login-glow login-glow-b" />
      <div className="login-card">
        <section className="login-visual">
          <div className="login-visual-frame">
            <img src="/bureau-direction.png" alt="مكتب المحاماة" />
            <div className="login-visual-caption">
              <span className="gold-rule" />
              <span>مساحة عمل قانونية خاصة</span>
            </div>
          </div>
          <div className="login-visual-brand">
            <p className="login-visual-ar">لوحة قيادة البريد الإلكتروني</p>
            <p className="login-visual-tag">إدارة البريد القانوني</p>
            <p className="login-visual-fr">Gestion Boîte Mail</p>
            <ul>
              <li>ترتيب الوارد حسب شركات التأمين</li>
              <li>تلخيص وتصنيف وتحديد الأولويات</li>
              <li>صياغة الردود ومزامنة Gmail مع إرفاق الوثائق</li>
            </ul>
          </div>
        </section>

        <section className="login-form-side">
          <div className="login-badge">
            <img src="/petit-bureau.png" alt="شعار لوحة قيادة البريد الإلكتروني" />
            <div>
              <strong>لوحة قيادة البريد الإلكتروني</strong>
              <span>إدارة البريد القانوني</span>
            </div>
          </div>
          <h1>
            مرحبًا بك مجددًا
            <span className="playfair">Gestion Boîte Mail</span>
          </h1>
          <p className="login-sub">أدخل كلمة المرور للوصول إلى صندوق البريد القانوني وملفات التأمين.</p>

          <form onSubmit={submit} className="login-form">
            <label htmlFor="dashboard-password">كلمة المرور</label>
            <div className={`password-field${error ? ' has-error' : ''}`}>
              <LockKeyhole size={18} />
              <input
                id="dashboard-password"
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                autoFocus
                dir="ltr"
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShow((s) => !s)}
                aria-label={show ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                tabIndex={-1}
              >
                {show ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? <Loader2 className="spin" size={18} /> : <Scale size={18} />}
              {busy ? 'جارٍ التحقق…' : 'دخول إلى مساحة العمل'}
            </button>
          </form>

          <p className="login-foot">
            <LockKeyhole size={13} /> البيانات محفوظة محليًا على هذا الجهاز، والدخول محمي بجلسة مشفّرة.
          </p>
        </section>
      </div>
    </div>
  );
}
