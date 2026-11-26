import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';
import { useData } from '../lib/store';
import { periodLabel } from '../lib/format';
import { Loading } from './ui';

const TABS = [
  { to: '/', label: '가계부', path: '' },
  { to: '/fixed', label: '고정관리', path: '/fixed' },
  { to: '/dashboard', label: '대시보드', path: '/stats' },
  { to: '/settings', label: '설정', path: null },
];

export default function Layout() {
  const { profile, period, startDay, error, reload } = useData();
  const loc = useLocation();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const menuRef = useRef();

  // 데스크톱 단축키: Alt(⌥)/⌘/Ctrl + 1~4
  useEffect(() => {
    const k = (e) => {
      if (!(e.altKey || e.metaKey || e.ctrlKey)) return;
      const i = ['1', '2', '3', '4'].indexOf(e.key);
      if (i < 0) return;
      e.preventDefault();
      nav(TABS[i].to);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [nav]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => menuRef.current && !menuRef.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  useEffect(() => setOpen(false), [loc.pathname]);

  if (error) {
    return (
      <div className="auth">
        <div className="auth-mid">
          <p className="err">[fail] {error}</p>
          <p className="c-2" style={{ fontSize: 14, lineHeight: 1.6 }}>Supabase 스키마(supabase/schema.sql)가 적용되었는지 확인해 주세요.</p>
          <button className="btn-outline" onClick={reload}>다시 시도</button>
          <button className="btn-outline" onClick={() => supabase.auth.signOut()}>로그아웃</button>
        </div>
      </div>
    );
  }
  if (!profile || !period) return <Loading />;

  const active = TABS.find((t) => (t.to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(t.to))) ?? TABS[0];
  const pathText = active.path === null ? '~/config.yml' : `~/${periodLabel(period, startDay)}${active.path}`;
  const initial = (profile.name || '?').slice(0, 1);

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-in">
          <div className="topbar-row">
            <span className="mono topbar-path">
              <span className="c-green">●</span>{' '}
              <span className="topbar-brand">텅장 디버깅 · </span>tj-debug <span className="c-fg">{pathText}</span>
            </span>
            <div className="topbar-user" ref={menuRef}>
              <span className="topbar-name">{profile.name}</span>
              <button className="avatar" aria-label="계정 메뉴" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{initial}</button>
              {open && (
                <div className="menu" role="menu">
                  <div className="menu-head">
                    <div className="c-fg" style={{ fontWeight: 600 }}>{profile.name}</div>
                    <div className="mono" style={{ fontSize: 12 }}>@{profile.username}</div>
                  </div>
                  <button role="menuitem" onClick={() => nav('/settings')}>설정</button>
                  <button role="menuitem" onClick={() => supabase.auth.signOut()}>
                    <span className="mono c-green">$</span> 로그아웃
                  </button>
                </div>
              )}
            </div>
          </div>
          <nav aria-label="화면 탭" className="tabs">
            {TABS.map((t, i) => (
              <NavLink key={t.to} to={t.to} end={t.to === '/'} className={({ isActive }) => 'tab' + (isActive ? ' on' : '')}>
                <span className="k k-m">{i + 1}</span>
                <span className="k k-d">⌘{i + 1}</span>
                {t.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>
      <Outlet />
    </div>
  );
}
