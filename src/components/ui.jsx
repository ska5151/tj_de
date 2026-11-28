import { useEffect, useRef, useState } from 'react';
import { useData } from '../lib/store';
import { currentPeriod, periodLabel, periodRange, shiftPeriod, TYPES, TYPE_COLOR } from '../lib/format';

export const ChevronLeft = ({ size = 18 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
);
export const ChevronRight = ({ size = 18 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
);
export const XIcon = ({ size = 16 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M18 6L6 18M6 6l12 12" /></svg>
);
export const PencilIcon = ({ size = 15 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z" /></svg>
);

export const SearchIcon = ({ size = 18 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
);

export const PlusIcon =({ size = 26 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
);

/** 하단 탭바 아이콘 */
const TabSvg = ({ children }) => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{children}</svg>
);
export const TAB_ICONS = {
  ledger: <TabSvg><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></TabSvg>,
  fixed: <TabSvg><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M3 10h18M8 3v4M16 3v4" /><path d="M9 15l2 2 4-4" /></TabSvg>,
  dashboard: <TabSvg><path d="M4 20V10M10 20V4M16 20v-7M21 20H3" /></TabSvg>,
  settings: <TabSvg><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></TabSvg>,
};

/**
 * 빈 화면 — 터미널 출력처럼
 *   $ ls ~/2026-11
 *   0 items
 *   이 달의 기록이 없어요.
 */
export function Empty({ cmd, children, as: Tag = 'div', card = true }) {
  return (
    <Tag className={'empty term' + (card ? ' card' : '')}>
      <span className="cmd"><span className="c-green">$</span> {cmd}</span>
      <span className="out">0 items</span>
      {children && <span className="msg">{children}</span>}
    </Tag>
  );
}

export function MonthNav() {
  const { period, setPeriod, startDay } = useData();
  const r = periodRange(period, startDay);
  const now = currentPeriod(startDay);
  return (
    <div className="month-nav">
      <button className="iconbtn" aria-label="이전 달" onClick={() => setPeriod(shiftPeriod(period, -1))}><ChevronLeft /></button>
      <div className="mid">
        <div className="ym">{periodLabel(period, startDay)}</div>
        <div className="rng">{r.start} ~ {r.end}</div>
      </div>
      <button className="iconbtn" aria-label="다음 달" onClick={() => setPeriod(shiftPeriod(period, 1))}><ChevronRight /></button>
      <button className="ghost month-now" disabled={period === now} aria-label="당월로 이동" onClick={() => setPeriod(now)}>당월</button>
    </div>
  );
}

/** 지출 / 수입 / 이체 세그먼트 */
export function TypeSeg({ value, onChange, role = 'radiogroup', onPanel = false }) {
  const itemRole = role === 'radiogroup' ? 'radio' : 'tab';
  return (
    <div role={role} aria-label="유형" className={'seg' + (onPanel ? ' on-panel' : '')} style={{ gridTemplateColumns: 'repeat(3,minmax(0,1fr))' }}>
      {TYPES.map(([id, label]) => {
        const on = value === id;
        return (
          <button
            key={id}
            type="button"
            role={itemRole}
            {...(itemRole === 'radio' ? { 'aria-checked': on } : { 'aria-selected': on })}
            className={on ? 'on' : ''}
            style={on ? { color: TYPE_COLOR[id] } : undefined}
            onClick={() => onChange(id)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}

export function Sheet({ title, onClose, children }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && closeRef.current();
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, []);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-head">
          <h2>&gt; {title}_</h2>
          <button className="xbtn" aria-label="닫기" onClick={onClose}><XIcon /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const Loading = ({ text = 'loading' }) => (
  <div className="loading"><span className="c-green">$</span>&nbsp;{text}…&nbsp;<span className="cursor" aria-hidden="true" /></div>
);

export function useIsDesktop() {
  const q = '(min-width: 1024px)';
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, []);
  return m;
}

export const GripIcon = ({ size = 16 }) => (
  <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="6" r="1.6" /><circle cx="15" cy="6" r="1.6" /><circle cx="9" cy="12" r="1.6" /><circle cx="15" cy="12" r="1.6" /><circle cx="9" cy="18" r="1.6" /><circle cx="15" cy="18" r="1.6" /></svg>
);
