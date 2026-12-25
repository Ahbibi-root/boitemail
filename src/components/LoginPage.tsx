import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2, LockKeyhole, Mail, Phone, User, UserPlus, LogIn, ShieldCheck } from 'lucide-react';
import { api } from '../api';

type Mode = 'login' | 'register';

export function LoginPage({ onSuccess }: { onSuccess: () => void }) {
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingMsg, setPendingMsg] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    let mounted = true;
    api.authState().then((s) => {
      if (!mounted) return;
      if (s?.needsSetup) { setNeedsSetup(true); setMode('register'); }
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setPendingMsg('');
    if (mode === 'register') {
      if (name.trim().length < 2) return setError('أدخل الاسم الكامل.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('أدخل بريداً إلكترونياً صالحاً.');
      if (phone.trim().length < 8) return setError('أدخل رقم واتساب صالحاً.');
      if (password.length < 8) return setError('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
    } else {
      if (!email.trim() || !password) return setError('أدخل البريد الإلكتروني وكلمة المرور.');
    }
    setBusy(true);
    try {
      if (mode === 'register') {
        const res = await api.register({ name: name.trim(), email: email.trim(), phone: phone.trim(), password });
        if (res.pending) {
          setPendingMsg('تم إنشاء حسابك بنجاح. الحساب الآن في انتظار مصادقة المسؤول قبل تفعيل الدخول.');
          setMode('login');
          setPassword('');
        } else {
          onSuccess();
        }
      } else {
        const res = await api.login({ email: email.trim(), password });
        if ((res as any)?.code === 'PENDING_APPROVAL') {
          setPendingMsg('حسابك قيد انتظار مصادقة المسؤول.');
        } else {
          onSuccess();
        }
      }
    } catch (err: any) {
      if (err?.data?.code === 'PENDING_APPROVAL' || err?.message?.includes('انتظار مصادقة')) {
        setPendingMsg(err?.message || 'حسابك قيد انتظار مصادقة المسؤول.');
      } else {
        setError(err instanceof Error ? err.message : 'تعذر إتمام العملية.');
      }
      setBusy(false);
      return;
    }
    setBusy(false);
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
              <span>منصة رقمية قانونية موثوقة</span>
            </div>
          </div>
          <div className="login-visual-brand">
            <p className="login-visual-ar">لوحة قيادة البريد الإلكتروني القانوني</p>
            <p className="login-visual-tag">إدارة البريد القانوني</p>
            <p className="login-visual-fr">Gestion Boîte Mail</p>
            <ul>
              <li>فرز الوارد حسب طابع المحاماة</li>
              <li>الردود والتصنيف ومواعيد الأولويات</li>
              <li>مزامنة البريد ومتابعة Gmail بشكل آمن</li>
            </ul>
          </div>
        </section>

        <section className="login-form-side">
          <div className="login-badge">
            <img src="/petit-bureau.png" alt="شعار لوحة قيادة البريد الإلكتروني" />
            <div>
              <strong>لوحة قيادة البريد الإلكتروني القانوني</strong>
              <span>إدارة البريد القانوني</span>
            </div>
          </div>
          <h1>
            {mode === 'register' ? (needsSetup ? 'إنشاء حساب المسؤول' : 'إنشاء حساب جديد') : 'مرحبًا بعودتك'}
            <span className="playfair">Gestion Boîte Mail</span>
          </h1>
          <p className="login-sub">
            {mode === 'register'
              ? (needsSetup
                ? 'هذه أول مرة يُشغَّل فيها التطبيق. أنشئ حساب المسؤول ببياناتك (ستُستخدم أيضاً في إعدادات الربط).'
                : 'أدخل بياناتك الشخصية ليتم ربطها بالتطبيق. بعد التسجيل يلزم مصادقة المسؤول لتفعيل الدخول.')
              : 'سجّل الدخول بحسابك لمتابعة البريد والمهام القانونية.'}
          </p>

          <div className="login-tabs" style={{display:'flex',gap:8,marginBottom:16}}>
            <button type="button" className={`btn ${mode==='login'?'btn-primary':'btn-ghost'}`} onClick={() => { setMode('login'); setError(''); setPendingMsg(''); }} style={{flex:1}}>
              <LogIn size={16} /> تسجيل الدخول
            </button>
            <button type="button" className={`btn ${mode==='register'?'btn-primary':'btn-ghost'}`} onClick={() => { setMode('register'); setError(''); setPendingMsg(''); }} style={{flex:1}}>
              <UserPlus size={16} /> حساب جديد
            </button>
          </div>

          {pendingMsg && (
            <div className="form-error" role="status" style={{background:'#f6f3ea', color:'#7a5b12', border:'1px solid #eadfbf', padding:'10px 12px', borderRadius:10, marginBottom:12}}>
              <ShieldCheck size={16} style={{verticalAlign:'middle', marginLeft:6}} /> {pendingMsg}
            </div>
          )}

          <form onSubmit={submit} className="login-form">
            {mode === 'register' && (
              <>
                <label htmlFor="reg-name">الاسم الكامل</label>
                <div className="password-field">
                  <User size={18} />
                  <input id="reg-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="الاسم والنسب" autoComplete="name" />
                </div>
              </>
            )}

            <label htmlFor="reg-email">البريد الإلكتروني</label>
            <div className={`password-field${error && !email ? ' has-error' : ''}`}>
              <Mail size={18} />
              <input id="reg-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" autoComplete="email" dir="ltr" />
            </div>

            {mode === 'register' && (
              <>
                <label htmlFor="reg-phone">رقم واتساب</label>
                <div className="password-field">
                  <Phone size={18} />
                  <input id="reg-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+2126..." autoComplete="tel" dir="ltr" />
                </div>
              </>
            )}

            <label htmlFor="reg-password">كلمة المرور</label>
            <div className={`password-field${error && !password ? ' has-error' : ''}`}>
              <LockKeyhole size={18} />
              <input
                id="reg-password"
                type={show ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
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

            {error && <p className="form-error" role="alert">{error}</p>}

            <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
              {busy ? <Loader2 className="spin" size={18} /> : (mode === 'register' ? <UserPlus size={18} /> : <LogIn size={18} />)}
              {busy ? 'جارٍ المعالجة...' : (mode === 'register' ? (needsSetup ? 'إنشاء حساب المسؤول' : 'إنشاء الحساب') : 'تسجيل الدخول')}
            </button>
          </form>

          <div style={{marginTop:14}}>
            <button type="button" className="btn btn-ghost btn-block google-login" onClick={async () => {
              setError(''); setPendingMsg('');
              try {
                const r = await api.authState();
                if (!r.supabaseEnabled) { setError('تسجيل الدخول عبر Google يتطلب تفعيل Supabase من إعدادات المسؤول أولاً.'); return; }
                const res = await (await fetch('/api/auth/google')).json();
                if (res?.url) window.location.href = res.url;
                else setError(res?.error || 'تعذر بدء تسجيل الدخول عبر Google.');
              } catch (e:any) { setError(e?.message || 'تعذر بدء تسجيل الدخول عبر Google.'); }
            }}>
              <Mail size={16} /> المتابعة بحساب Google (Gmail)
            </button>
            <p style={{fontSize:12,color:'#6b7280',marginTop:8,textAlign:'center'}}>يتطلب تفعيل Google Provider في Supabase من المسؤول.</p>
          </div>

          <p className="login-foot">
            <LockKeyhole size={13} /> {needsSetup ? 'الحساب الأول يصبح مسؤولاً ويستطيع مصادقة المستخدمين الآخرين.' : 'إذا أنشأت حساباً جديداً فسيحتاج إلى مصادقة المسؤول قبل الدخول.'}
          </p>
        </section>
      </div>
    </div>
  );
}
