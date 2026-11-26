import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useAuth, useToast } from '../lib/store';

export default function Reset() {
  const { session, setRecovery } = useAuth();
  const toast = useToast();
  const nav = useNavigate();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const ok = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/.test(pw) && pw === pw2;

  const submit = async (e) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { toast(error.message, false); return; }
    setRecovery(false);
    toast('비밀번호 변경 완료');
    nav('/', { replace: true });
  };

  return (
    <div className="auth">
      <form className="auth-mid" onSubmit={submit} style={{ gap: 16 }}>
        <p className="mono c-3" style={{ margin: 0, fontSize: 13 }}><span className="c-green">$</span> <span className="c-fg">tj-debug passwd</span></p>
        <h1 style={{ fontSize: 26 }}>새 비밀번호 설정</h1>
        {!session && <p className="err" style={{ margin: 0 }}>[wait] 메일의 재설정 링크로 접속해 주세요.</p>}
        <label className="field"><span className="lbl">새 비밀번호</span>
          <input className="auth-inp" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="8자 이상, 영문+숫자" /></label>
        <label className="field"><span className="lbl">비밀번호 확인</span>
          <input className={'auth-inp' + (pw2 && pw !== pw2 ? ' bad' : '')} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        <button className="btn-primary" disabled={!ok || !session || busy}>{busy ? '변경 중…' : '비밀번호 변경'}</button>
      </form>
    </div>
  );
}
