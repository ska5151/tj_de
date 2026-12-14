import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { formatPhone } from '../lib/format';
import { Sheet } from '../components/ui';

export default function Login() {
  const [id, setId] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [sheet, setSheet] = useState(null); // 'find' | 'reset'

  const submit = async (e) => {
    e.preventDefault();
    if (!id || !pw) { setErr('아이디와 비밀번호를 입력해 주세요'); return; }
    setBusy(true); setErr('');
    let email = id.trim();
    if (!email.includes('@')) {
      // 비밀번호까지 맞아야 이메일을 돌려받음 (아이디만으로는 이메일을 알 수 없음)
      const { data, error } = await supabase.rpc('login_email', { uname: email, pw });
      if (error || !data) {
        setBusy(false);
        setErr(/too_many_attempts/.test(error?.message || '')
          ? '로그인 시도가 너무 많아요. 15분 뒤에 다시 시도해 주세요'
          : '아이디 또는 비밀번호가 올바르지 않습니다');
        return;
      }
      email = data;
    }
    const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
    setBusy(false);
    if (error) {
      setErr(/confirm/i.test(error.message) ? '이메일 인증을 먼저 완료해 주세요' : '아이디 또는 비밀번호가 올바르지 않습니다');
    }
  };

  return (
    <div className="auth">
      <div className="auth-mid">
        <div className="card" style={{ overflow: 'hidden' }}>
          <div className="term-bar" style={{ height: 36, background: 'var(--bg-deep)' }}>
            <span className="dot" aria-hidden="true" /><span className="dot" aria-hidden="true" /><span className="dot" aria-hidden="true" />
            <span className="t">tj-debug — login</span>
          </div>
          <div className="mono" style={{ padding: '18px 16px 20px', fontSize: 13, lineHeight: 1.9, color: 'var(--fg-3)' }}>
            <div><span className="c-green">$</span> <span className="c-fg">tj-debug --version</span></div>
            <div>텅장 디버깅 v1.0.0</div>
            <div><span className="c-green">$</span> <span className="c-fg">tj-debug status</span></div>
            <div><span className="c-orange">warn</span> 통장 잔고 누수 의심</div>
            <div>
              <span className="c-green">$</span> <span className="c-fg">tj-debug login</span>
              <span className="cursor" aria-hidden="true" style={{ marginLeft: 4, verticalAlign: -2 }} />
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h1>텅장 디버깅</h1>
          <p className="auth-lead">돈이 새는 곳을 한 줄씩 추적하는 가계부.<br />로그인하면 바로 기록할 수 있어요.</p>
        </div>

        <form aria-label="로그인" onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="lbl">아이디</span>
            <input className="auth-inp mono" autoComplete="username" autoCapitalize="none" value={id} onChange={(e) => setId(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="lbl">비밀번호</span>
            <input className="auth-inp" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
          </label>
          {err && <p className="err" role="alert" style={{ margin: 0 }}>✕ {err}</p>}
          <button type="submit" className="btn-primary" style={{ marginTop: 4 }} disabled={busy}>{busy ? '로그인 중…' : '로그인'}</button>
          <Link to="/signup" className="btn-outline"><span className="mono c-green" style={{ fontSize: 14 }}>$</span> 회원가입</Link>
        </form>
      </div>

      <p className="auth-foot" style={{ marginTop: 24 }}>
        <button type="button" onClick={() => setSheet('find')}>아이디 찾기</button> · <button type="button" onClick={() => setSheet('reset')}>비밀번호 재설정</button>
      </p>

      {sheet === 'find' && <FindId onClose={() => setSheet(null)} />}
      {sheet === 'reset' && <ResetPw onClose={() => setSheet(null)} />}
    </div>
  );
}

function FindId({ onClose }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [res, setRes] = useState(null);
  const go = async (e) => {
    e.preventDefault();
    const { data } = await supabase.rpc('find_username', { p_name: name.trim(), p_phone: phone });
    setRes(data ? { ok: true, text: `아이디: ${data}` } : { ok: false, text: '일치하는 계정이 없습니다' });
  };
  return (
    <Sheet title="find --id" onClose={onClose}>
      <form onSubmit={go} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="field"><span className="lbl">이름</span><input className="inp" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <label className="field"><span className="lbl">전화번호</span><input className="inp mono" type="tel" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="010-0000-0000" /></label>
        {res && <p className="mono" style={{ margin: 0, fontSize: 13, color: res.ok ? 'var(--green)' : 'var(--red)' }}>{res.ok ? '✓' : '✕'} {res.text}</p>}
        <button className="btn-primary" style={{ height: 48 }} disabled={!name || phone.length < 12}>아이디 찾기</button>
      </form>
    </Sheet>
  );
}

function ResetPw({ onClose }) {
  const [email, setEmail] = useState('');
  const [res, setRes] = useState(null);
  const go = async (e) => {
    e.preventDefault();
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin + '/reset' });
    setRes(error ? { ok: false, text: error.message } : { ok: true, text: '재설정 메일을 보냈어요. 메일함을 확인해 주세요' });
  };
  return (
    <Sheet title="passwd --reset" onClose={onClose}>
      <form onSubmit={go} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="field"><span className="lbl">가입한 이메일</span><input className="inp" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="name@example.com" /></label>
        {res && <p className="mono" style={{ margin: 0, fontSize: 13, color: res.ok ? 'var(--green)' : 'var(--red)' }}>{res.ok ? '✓' : '✕'} {res.text}</p>}
        <button className="btn-primary" style={{ height: 48 }} disabled={!email}>재설정 메일 보내기</button>
      </form>
    </Sheet>
  );
}
