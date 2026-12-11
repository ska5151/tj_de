import { useCallback, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAllTransactions, useData, useIsFixed, useToast, useTransactions } from '../lib/store';
import { sumByType, txMatcher } from '../lib/search';
import { DOW, parseYmd, periodLabel, periodRange, signed, signedTotal, today, TYPE_COLOR, TYPE_LABEL, won } from '../lib/format';
import EntryForm from '../components/EntryForm';
import TxSheet from '../components/TxSheet';
import { Empty, MonthNav, PencilIcon, SearchIcon, useIsDesktop, XIcon } from '../components/ui';

function useLedger() {
  const { period, startDay, catMap, assetMap, touch } = useData();
  const toast = useToast();
  const r = periodRange(period, startDay);
  const { rows, error } = useTransactions(r.start, r.end);

  // 고정지출 내역 (고정관리 결제 체크로 등록 + 가계부에서 고정지출로 체크)
  const fixedFn = useIsFixed();
  const isFixed = useCallback((t) => !!fixedFn?.(t), [fixedFn]);

  // 지출(out)은 고정지출을 제외하고, 고정지출(fixed)은 따로 합산
  const sums = useMemo(() => {
    const s = { in: 0, out: 0, fixed: 0, move: 0 };
    (rows || []).forEach((t) => {
      const k = t.type === 'out' && fixedFn?.(t) ? 'fixed' : t.type;
      s[k] += Number(t.amount);
    });
    s.net = s.in - s.out - s.fixed; // 자산: 수입 - 지출 - 고정지출 (이체는 자산 간 이동이라 제외)
    return s;
  }, [rows, fixedFn]);

  const assetText = useCallback((t) => {
    if (t.type !== 'move') return assetMap[t.asset_id]?.name ?? '-';
    // 이체는 출금·입금 자산을 '없음'으로 둘 수 있음 (가계부 밖 계좌와 주고받은 돈)
    return `${assetMap[t.asset_id]?.name ?? '없음'} → ${assetMap[t.to_asset_id]?.name ?? '없음'}`;
  }, [assetMap]);
  const catName = useCallback((t) => catMap[t.category_id]?.name ?? TYPE_LABEL[t.type], [catMap]);

  // 검색 — 범위: 이 달(month) / 전체 기간(all). 전체 기간은 고를 때만 불러옴
  const [q, setQ] = useState('');
  const [scope, setScope] = useState('month');
  const all = useAllTransactions(scope === 'all');
  const match = useMemo(() => txMatcher(q, (t) => [catName(t), assetText(t)]), [q, catName, assetText]);
  const base = scope === 'all' ? all.rows : rows;

  const remove = async (t) => {
    if (!window.confirm(`${catName(t)} ${won(t.amount)}원 내역을 삭제할까요?`)) return;
    const { error: e } = await supabase.from('transactions').delete().eq('id', t.id);
    if (e) toast(e.message, false);
    else { toast('내역 삭제'); touch(); }
  };

  return {
    period: periodLabel(period, startDay), r, rows, error: error || all.error, sums, assetText, catName, remove, isFixed,
    q, setQ, scope, setScope, match, base,
  };
}

/** 내역의 해시태그 */
function Tags({ t }) {
  if (!t.tags?.length) return null;
  return <span className="tags">{t.tags.map((x) => '#' + x).join(' ')}</span>;
}

/** 고정지출 내역 표시 */
function FixedTag() {
  return <span className="fx-tag" title="고정지출 내역">고정</span>;
}

/** 터미널 명령 표시: ledger ls --month 2026-11 | grep "치킨" */
const lsCmd = (L) => `ledger ls ${L.scope === 'all' ? '--all' : '--month ' + L.period}${L.q.trim() ? ` | grep "${L.q.trim()}"` : ''}`;

/** 자산(수입 - 지출 - 고정지출) 표시: 남으면 +초록, 모자라면 -빨강 */
const netText = (n) => (n > 0 ? '+' : n < 0 ? '-' : '') + won(Math.abs(n));
const netTone = (n) => (n > 0 ? 'c-in' : n < 0 ? 'c-fail' : '');

/** 검색 결과 합계 (지출 · 수입 · 이체 중 있는 것만) */
function FoundSum({ list }) {
  const s = sumByType(list);
  const parts = [
    s.out > 0 && <span key="out" className="c-out">지출 -{won(s.out)}원</span>,
    s.in > 0 && <span key="in" className="c-in">수입 +{won(s.in)}원</span>,
    s.move > 0 && <span key="move" className="c-move">이체 {won(s.move)}원</span>,
  ].filter(Boolean);
  if (!parts.length) return null;
  return <span className="found-sum">{parts}</span>;
}

/** 검색 범위 선택 (이 달 / 전체 기간) */
function ScopeSeg({ L }) {
  return (
    <div role="radiogroup" aria-label="검색 범위" className="seg cols sm" style={{ '--n': 2 }}>
      {[['month', '이 달'], ['all', '전체 기간']].map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={L.scope === id} className={L.scope === id ? 'on' : ''} onClick={() => L.setScope(id)}>{label}</button>
      ))}
    </div>
  );
}

export default function Ledger() {
  const desk = useIsDesktop();
  const [editing, setEditing] = useState(null); // 수정 중인 내역
  const L = { ...useLedger(), edit: setEditing };
  if (L.error) return <p className="err" style={{ padding: 16 }}>[fail] {L.error}</p>;
  return (
    <>
      {desk ? <LedgerDesktop L={L} /> : <LedgerMobile L={L} />}
      {editing && <TxSheet key={editing.id} tx={editing} onClose={() => setEditing(null)} />}
    </>
  );
}

/* ======================= mobile ======================= */
function LedgerMobile({ L }) {
  const [all, setAll] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const { rows, sums, period } = L;
  const searching = searchOpen && !!L.match;
  const found = useMemo(() => (searching && L.base ? L.base.filter(L.match) : null), [searching, L.base, L.match]);

  const days = useMemo(() => {
    const list = searching ? found || [] : all ? rows || [] : (rows || []).slice(0, 6);
    const map = new Map();
    list.forEach((t) => {
      if (!map.has(t.date)) map.set(t.date, []);
      map.get(t.date).push(t);
    });
    return [...map.entries()].map(([date, items]) => ({
      date,
      dow: DOW[parseYmd(date).getDay()],
      total: items.reduce((s, t) => s + (t.type === 'in' ? +t.amount : t.type === 'out' ? -t.amount : 0), 0),
      items,
    }));
  }, [rows, all, searching, found]);

  const closeSearch = () => { setSearchOpen(false); L.setQ(''); L.setScope('month'); };

  return (
    <main className="page ledger">
      <section aria-label="이번 달 요약" style={{ padding: '16px 16px 4px' }}>
        <div style={{ marginBottom: 12 }}><MonthNav /></div>
        <p className="mono" style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--fg-3)' }}><span className="c-green">$</span> summary --month {period}</p>
        <div className="sum3">
          <div className="sum-card"><div className="k">수입</div><div className="v c-in">+{won(sums.in)}<span className="u">원</span></div></div>
          <div className="sum-card"><div className="k">지출</div><div className="v c-out">-{won(sums.out)}<span className="u">원</span></div></div>
          <div className="sum-card"><div className="k">고정지출</div><div className="v c-fixed">-{won(sums.fixed)}<span className="u">원</span></div></div>
          <div className="sum-card"><div className="k">자산</div><div className={'v ' + netTone(sums.net)}>{netText(sums.net)}<span className="u">원</span></div></div>
        </div>
      </section>

      <div style={{ margin: '12px 16px 0' }}><EntryForm /></div>

      <section aria-label={searching ? '검색 결과' : '최근 내역'} style={{ padding: '20px 16px 0', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{searching ? '검색 결과' : all ? '전체 내역' : '최근 내역'}</h2>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            {!searchOpen && rows && <span className="mono" style={{ fontSize: 12, color: 'var(--fg-3)' }}>이 달 {rows.length}건</span>}
            {searchOpen
              ? <button className="xbtn" aria-label="검색 닫기" onClick={closeSearch}><XIcon /></button>
              : <button className="xbtn edit" aria-label="내역 검색" onClick={() => setSearchOpen(true)}><SearchIcon /></button>}
          </span>
        </div>

        {searchOpen && (
          <div className="search-box">
            <input className="inp" type="search" autoFocus enterKeyHint="search" aria-label="메모 · 카테고리 · 자산 · #태그 · 금액 검색"
              placeholder="메모 · 카테고리 · #태그 · 금액" value={L.q} onChange={(e) => L.setQ(e.target.value)} />
            <ScopeSeg L={L} />
            {searching && (
              <p className="search-meta mono">
                <span><span className="c-green">$</span> {lsCmd(L)}</span>
                {found && <span>{found.length}건 <FoundSum list={found} /></span>}
              </p>
            )}
          </div>
        )}

        {(searching ? L.base === null : rows === null) && <div className="card empty">loading…</div>}
        {!searching && rows && rows.length === 0 && <Empty cmd={`ledger ls --month ${period}`}>이 달의 기록이 없어요. 위 입력창이나 + 버튼으로 첫 내역을 등록해 보세요.</Empty>}
        {found && found.length === 0 && (
          <Empty cmd={lsCmd(L)}>
            일치하는 내역이 없어요.{L.scope === 'month' && <> <button className="link-btn" onClick={() => L.setScope('all')}>전체 기간에서 찾기</button></>}
          </Empty>
        )}
        {days.map((d) => (
          <div key={d.date} className="tx-day">
            <div className="tx-dayhead">
              <span>{dayLabel(d.date)} ({d.dow}){relDay(d.date) && <span className="tx-rel">{relDay(d.date)}</span>}</span>
              <span className="mono">{signedTotal(d.total)}원</span>
            </div>
            <ul className="tx-cards">
              {d.items.map((t) => <li key={t.id}><TxCard t={t} L={L} /></li>)}
            </ul>
          </div>
        ))}
        {!searching && rows && rows.length > 6 && (
          <button className="ghost" onClick={() => setAll((a) => !a)} style={{ color: 'var(--c-info)' }}>
            {all ? '최근 내역만 보기' : `전체 내역 보기 (${rows.length}건)`}
          </button>
        )}
      </section>
    </main>
  );
}

// 올해가 아닌 날짜(전체 기간 검색)는 연도까지 표시
const dayLabel = (date) => {
  const [y, m, d] = date.split('-');
  return `${y === today().slice(0, 4) ? '' : `${y}년 `}${+m}월 ${+d}일`;
};
const relDay = (date) => {
  const t = parseYmd(today());
  const diff = Math.round((t - parseYmd(date)) / 86400000);
  return diff === 0 ? '오늘' : diff === 1 ? '어제' : null;
};

/** 모바일 내역 카드 */
function TxCard({ t, L }) {
  const color = TYPE_COLOR[t.type];
  return (
    <article className="tx-card" style={{ '--accent': color }}>
      <div className="tx-top">
        <span className="tx-title">
          <span className="tx-cat">{L.catName(t)}</span>
          {L.isFixed(t) && <FixedTag />}
        </span>
        <span className="tx-amt" style={{ color }}>
          {t.type === 'move' ? '⇄ ' + won(t.amount) : signed(t.type, t.amount)}원
        </span>
      </div>
      {t.memo && <p className="tx-memo">{t.memo}</p>}
      {t.tags?.length > 0 && (
        <div className="tx-tags" aria-label="해시태그">{t.tags.map((x) => <span key={x}>#{x}</span>)}</div>
      )}
      <div className="tx-foot">
        <span className="tx-meta"><span style={{ color, fontWeight: 600 }}>{TYPE_LABEL[t.type]}</span> · {L.assetText(t)}</span>
        <button className="xbtn edit" aria-label="내역 수정" onClick={() => L.edit(t)}><PencilIcon /></button>
        <button className="xbtn" aria-label="내역 삭제" onClick={() => L.remove(t)}><XIcon /></button>
      </div>
    </article>
  );
}

/* ======================= desktop ======================= */
const PAGE = 200; // 전체 기간처럼 내역이 많을 때 한 번에 그리는 행 수

function LedgerDesktop({ L }) {
  const { sums, base, match, isFixed } = L;
  const [ftype, setFtype] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const filtered = ftype !== 'all' || !!match;

  const list = useMemo(() => (base || []).filter((t) =>
    (ftype === 'all' || (ftype === 'fixed' ? isFixed(t) : t.type === ftype)) && (!match || match(t))),
  [base, ftype, match, isFixed]);
  const shown = list.slice(0, limit);

  return (
    <main className="page page-wide">
      <div className="ledger-desk">
        <EntryForm desktop />
        <section aria-label="내역" className="list">
          <MonthNav />
          <div className="sum4">
            <div className="sum-card"><div className="k">수입</div><div className="v c-in">+{won(sums.in)}원</div></div>
            <div className="sum-card"><div className="k">지출</div><div className="v c-out">-{won(sums.out)}원</div></div>
            <div className="sum-card"><div className="k">고정지출</div><div className="v c-fixed">-{won(sums.fixed)}원</div></div>
            <div className="sum-card"><div className="k">자산</div><div className={'v ' + netTone(sums.net)}>{netText(sums.net)}원</div></div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <p className="mono" style={{ margin: 0, fontSize: 13, color: 'var(--fg-3)' }}>
              <span className="c-green">$</span> {lsCmd(L)} <span className="c-2">· {base ? list.length : '…'}건</span>
              {filtered && base && <> <FoundSum list={list} /></>}
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="lbl">유형</span>
                <select className="inp" style={{ width: 'auto', height: 40 }} value={ftype} onChange={(e) => { setFtype(e.target.value); setLimit(PAGE); }}>
                  <option value="all">전체</option><option value="out">지출</option><option value="in">수입</option><option value="move">이체</option><option value="fixed">고정지출</option>
                </select>
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="lbl">기간</span>
                <select className="inp" style={{ width: 'auto', height: 40 }} value={L.scope} onChange={(e) => { L.setScope(e.target.value); setLimit(PAGE); }}>
                  <option value="month">이 달</option><option value="all">전체 기간</option>
                </select>
              </label>
              <input className="inp" type="search" aria-label="메모 · 카테고리 · 자산 · #태그 · 금액 검색" placeholder="grep 메모 · #태그 · 금액…"
                style={{ width: 220, height: 40 }} value={L.q} onChange={(e) => { L.setQ(e.target.value); setLimit(PAGE); }} />
            </div>
          </div>

          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>날짜</th><th>카테고리</th><th>유형</th><th>자산</th><th style={{ textAlign: 'right' }}>금액</th><th>메모 · 태그</th><th><span className="sr-only">수정 · 삭제</span></th></tr>
              </thead>
              <tbody>
                {base === null && <tr><td colSpan={7} className="empty">loading…</td></tr>}
                {base && list.length === 0 && (
                  <tr><td colSpan={7} className="empty mono">
                    {filtered ? '$ grep: 일치하는 내역이 없습니다' : L.scope === 'all' ? '기록이 없어요' : '이 달의 기록이 없어요'}
                    {filtered && L.scope === 'month' && <> · <button className="link-btn" onClick={() => L.setScope('all')}>전체 기간에서 찾기</button></>}
                  </td></tr>
                )}
                {shown.map((t) => (
                  <tr key={t.id}>
                    <td className="mono c-2">{t.date}</td>
                    <td style={{ fontWeight: 600 }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>{L.catName(t)}{L.isFixed(t) && <FixedTag />}</span>
                    </td>
                    <td><span className="pill" style={{ color: TYPE_COLOR[t.type] }}>{TYPE_LABEL[t.type]}</span></td>
                    <td className="c-2">{L.assetText(t)}</td>
                    <td className="mono" style={{ textAlign: 'right', fontWeight: 700, color: TYPE_COLOR[t.type] }}>{signed(t.type, t.amount)}원</td>
                    <td style={{ whiteSpace: 'normal', minWidth: 160 }}>
                      {t.memo && <div>{t.memo}</div>}
                      {t.tags?.length > 0 && <div style={{ marginTop: t.memo ? 2 : 0 }}><Tags t={t} /></div>}
                    </td>
                    <td style={{ width: 88, padding: '4px 8px' }}>
                      <div style={{ display: 'flex' }}>
                        <button className="xbtn" aria-label="내역 수정" onClick={() => L.edit(t)}><PencilIcon /></button>
                        <button className="xbtn" aria-label="내역 삭제" onClick={() => L.remove(t)}><XIcon /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {list.length > shown.length && (
            <button className="ghost" style={{ color: 'var(--c-info)' }} onClick={() => setLimit((n) => n + PAGE)}>
              더 보기 ({won(shown.length)} / {won(list.length)}건)
            </button>
          )}
        </section>
      </div>
    </main>
  );
}
