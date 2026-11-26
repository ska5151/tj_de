import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { formatPhone } from '../lib/format';
import { ChevronLeft } from '../components/ui';

const NAME = { username: '아이디', phone: '전화번호', email: '이메일' };
const OK = { username: '사용 가능한 아이디입니다', phone: '사용 가능한 전화번호입니다', email: '사용 가능한 이메일입니다' };
const DUP = { username: '이미 사용 중인 아이디입니다', phone: '이미 가입된 전화번호입니다', email: '이미 가입된 이메일입니다' };
const RX = {
  username: /^[a-z0-9]{4,16}$/,
  phone: /^01[016789]-\d{3,4}-\d{4}$/,
  email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
};
const FMT = { username: '영문 소문자·숫자 4~16자로 입력해 주세요', phone: '전화번호 형식이 올바르지 않습니다', email: '이메일 형식이 올바르지 않습니다' };

export default function Signup() {
  const [v, setV] = useState({ username: '', pw: '', pw2: '', name: '', phone: '', email: '' });
  const [chk, setChk] = useState({ username: 'idle', phone: 'idle', email: 'idle' }); // idle|ok|dup|bad|busy
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);

  const set = (k, val) => {
    setV((s) => ({ ...s, [k]: val }));
    if (k in chk) setChk((c) => ({ ...c, [k]: 'idle' }));
  };

  const check = async (k) => {
    const val = v[k].trim();
    if (!RX[k].test(val)) { setChk((c) => ({ ...c, [k]: 'bad' })); return; }
    setChk((c) => ({ ...c, [k]: 'busy' }));
    const { data, error } = await supabase.rpc('check_unique', { field: k, val });
    if (error) { setChk((c) => ({ ...c, [k]: 'idle' })); setErr(error.message); return; }
    setChk((c) => ({ ...c, [k]: data ? 'ok' : 'dup' }));
  };

  const pwOk = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(v.pw);
  const pw2Ok = v.pw2.length > 0 && v.pw === v.pw2;
  const keys = ['username', 'phone', 'email'];
  const pending = keys.filter((k) => chk[k] !== 'ok').length;
  const ready = pending === 0 && pwOk && pw2Ok && v.name.trim() && agree;

  const submit = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setErr('');
    const { data, error } = await supabase.auth.signUp({
      email: v.email.trim(),
      password: v.pw,
      options: {
        data: { username: v.username.trim(), name: v.name.trim(), phone: v.phone },
        emailRedirectTo: window.location.origin,
      },
    });
    setBusy(false);
    if (error) {
      setErr(/rate limit/i.test(error.message)
        ? '인증 메일 발송 한도를 초과했어요. Supabase에서 이메일 인증(Confirm email)이 꺼져 있는지 확인하거나 잠시 후 다시 시도해 주세요.'
        : error.message);
      return;
    }
    if (!data.session) setDone(v.email.trim()); // 이메일 인증이 켜진 경우
  };

  const msgFor = (k, hint) => {
    const st = chk[k];
    if (st === 'ok') return ['✓ ' + OK[k], 'var(--green)', false];
    if (st === 'dup') return ['✕ ' + DUP[k], 'var(--red)', true];
    if (st === 'bad') return ['✕ ' + FMT[k], 'var(--red)', true];
    if (st === 'busy') return ['확인 중…', 'var(--fg-3)', false];
    return [hint || '중복확인이 필요합니다', 'var(--fg-3)', false];
  };

  const fields = [
    { k: 'username', label: '아이디', type: 'text', ph: '영문 소문자·숫자 4~16자', ac: 'username', check: true },
    { k: 'pw', label: '비밀번호', type: 'password', ph: '8자 이상, 영문+숫자', ac: 'new-password',
      msg: v.pw && !pwOk ? ['✕ 영문·숫자 포함 8자 이상', 'var(--red)', true] : [pwOk ? '✓ 사용 가능한 비밀번호입니다' : '영문·숫자 포함 8자 이상', pwOk ? 'var(--green)' : 'var(--fg-3)', false] },
    { k: 'pw2', label: '비밀번호 확인', type: 'password', ph: '비밀번호를 한 번 더', ac: 'new-password',
      msg: v.pw2 ? (pw2Ok ? ['✓ 비밀번호가 일치합니다', 'var(--green)', false] : ['✕ 비밀번호가 일치하지 않습니다', 'var(--red)', true]) : ['', 'var(--fg-3)', false] },
    { k: 'name', label: '이름', type: 'text', ph: '실명 입력', ac: 'name', msg: ['', 'var(--fg-3)', false] },
    { k: 'phone', label: '전화번호', type: 'tel', ph: '010-0000-0000', ac: 'tel', check: true },
    { k: 'email', label: '이메일', type: 'email', ph: 'name@example.com', ac: 'email', check: true },
  ];

  if (done) {
    return (
      <div className="auth">
        <div className="auth-mid">
          <div className="term mono" style={{ padding: 16, fontSize: 13, lineHeight: 1.9, color: 'var(--fg-3)' }}>
            <div><span className="c-green">[ ok ]</span> useradd {v.username}</div>
            <div><span className="c-orange">[wait]</span> verify --email {done}</div>
          </div>
          <h1 style={{ fontSize: 26 }}>메일함을 확인해 주세요</h1>
          <p className="auth-lead">{done} 로 보낸 인증 링크를 누르면 가입이 완료돼요.</p>
          <Link to="/login" className="btn-primary">로그인으로</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <header className="signup-head">
        <Link to="/login" aria-label="로그인으로 돌아가기"><ChevronLeft size={20} /></Link>
        <span className="mono" style={{ fontSize: 13, color: 'var(--fg-3)' }}><span className="c-green">$</span> <span className="c-fg">tj-debug useradd</span></span>
      </header>

      <form aria-label="회원가입" onSubmit={submit} style={{ padding: '20px 20px calc(24px + env(safe-area-inset-bottom))', display: 'flex', flexDirection: 'column', gap: 18, width: '100%', maxWidth: 480, margin: '0 auto' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700 }}>회원가입</h1>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: 'var(--fg-2)' }}>아이디 · 전화번호 · 이메일은 중복확인 후 가입할 수 있어요.</p>
        </div>

        {fields.map((f) => {
          const [msg, color, bad] = f.check ? msgFor(f.k) : f.msg;
          const id = 'su-' + f.k;
          return (
            <div key={f.k} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label htmlFor={id} style={{ fontSize: 14, fontWeight: 600 }}>{f.label} <span className="c-orange" aria-label="필수">*</span></label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id={id}
                  className={'auth-inp' + (bad ? ' bad' : '')}
                  style={{ flex: 1 }}
                  type={f.type}
                  value={v[f.k]}
                  placeholder={f.ph}
                  autoComplete={f.ac}
                  autoCapitalize="none"
                  aria-describedby={id + '-msg'}
                  inputMode={f.k === 'phone' ? 'numeric' : undefined}
                  onChange={(e) => {
                    let val = e.target.value;
                    if (f.k === 'phone') val = formatPhone(val);
                    if (f.k === 'username') val = val.toLowerCase();
                    set(f.k, val);
                  }}
                />
                {f.check && (
                  <button type="button" onClick={() => check(f.k)} disabled={!v[f.k] || chk[f.k] === 'busy'}
                    style={{ flex: 'none', height: 48, padding: '0 14px', border: '1px solid var(--line)', borderRadius: 6, background: 'var(--raised)', color: chk[f.k] === 'ok' ? 'var(--green)' : 'var(--fg)', fontSize: 14, fontWeight: 600 }}>
                    {chk[f.k] === 'ok' ? '확인됨' : '중복확인'}
                  </button>
                )}
              </div>
              <span id={id + '-msg'} className="mono" style={{ fontSize: 12, minHeight: 16, color }}>{msg}</span>
            </div>
          );
        })}

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14, lineHeight: 1.5, color: 'var(--fg-2)', padding: '4px 0' }}>
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} style={{ width: 20, height: 20, margin: '1px 0 0', accentColor: 'var(--green)', flex: 'none' }} />
          <span><a href="#terms">이용약관</a> 및 <a href="#privacy">개인정보 처리방침</a>에 동의합니다.</span>
        </label>

        <div className="mono" style={{ background: 'var(--bg-deep)', border: '1px solid var(--line)', borderRadius: 8, padding: '10px 12px', fontSize: 12, lineHeight: 1.8, color: 'var(--fg-3)' }}>
          {keys.map((k) => {
            const st = chk[k];
            const tag = st === 'ok' ? '[ ok ]' : st === 'dup' || st === 'bad' ? '[fail]' : '[wait]';
            const c = st === 'ok' ? 'var(--green)' : st === 'dup' || st === 'bad' ? 'var(--red)' : 'var(--fg-2)';
            return <div key={k}><span style={{ color: c }}>{tag}</span> check --unique {k === 'username' ? 'id' : k} ({NAME[k]})</div>;
          })}
        </div>

        {err && <p className="err" role="alert" style={{ margin: 0 }}>✕ {err}</p>}

        {ready ? (
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? '가입 중…' : '가입하기'}</button>
        ) : (
          <button type="submit" className="btn-primary" disabled>
            {pending > 0 ? `가입하기 · 중복확인 ${pending}건 남음` : !agree ? '가입하기 · 약관 동의 필요' : '가입하기 · 입력값 확인 필요'}
          </button>
        )}

        <p style={{ margin: 0, textAlign: 'center', fontSize: 14, color: 'var(--fg-2)' }}>이미 계정이 있나요? <Link to="/login">로그인</Link></p>
      </form>
    </div>
  );
}
