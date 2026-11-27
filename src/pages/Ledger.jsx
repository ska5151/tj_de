import { useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useData, useIsFixed, useToast, useTransactions } from '../lib/store';
import { DOW, parseYmd, periodLabel, periodRange, signed, signedTotal, today, TYPE_COLOR, TYPE_LABEL, won } from '../lib/format';
import EntryForm from '../components/EntryForm';
import TxSheet from '../components/TxSheet';
import { MonthNav, PencilIcon, useIsDesktop, XIcon } from '../components/ui';

function useLedger() {
  const { period, startDay, catMap, assetMap, touch } = useData();
  const toast = useToast();
  const r = periodRange(period, startDay);
  const { rows, error } = useTransactions(r.start, r.end);

  // 고정지출 내역 (고정관리 결제 체크로 등록 + 가계부에서 고정지출로 체크)
  const fixedFn = useIsFixed();
  const isFixed = (t) => !!fixedFn?.(t);

  // 지출(out)은 고정지출을 제외하고, 고정지출(fixed)은 따로 합산
  const sums = useMemo(() => {
    const s = { in: 0, out: 0, fixed: 0, move: 0 };
    (rows || []).forEach((t) => {
      const k = t.type === 'out' && fixedFn?.(t) ? 'fixed' : t.type;
      s[k] += Number(t.amount);
    });
    return s;
  }, [rows, fixedFn]);

  const assetText = (t) => {
    const a = assetMap[t.asset_id]?.name ?? '-';
    if (t.type !== 'move') return a;
    return `${a} → ${assetMap[t.to_asset_id]?.name ?? '-'}`;
  };
  const catName = (t) => catMap[t.category_id]?.name ?? TYPE_LABEL[t.type];

  const remove = async (t) => {
    if (!window.confirm(`${catName(t)} ${won(t.amount)}원 내역을 삭제할까요?`)) return;
    const { error: e } = await supabase.from('transactions').delete().eq('id', t.id);
    if (e) toast(e.message, false);
    else { toast('내역 삭제'); touch(); }
  };

  return { period: periodLabel(period, startDay), r, rows, error, sums, assetText, catName, remove, isFixed };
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
  const { rows, sums, period } = L;

  const days = useMemo(() => {
    const list = all ? rows || [] : (rows || []).slice(0, 6);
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
  }, [rows, all]);

  return (
    <main className="page ledger">
      <section aria-label="이번 달 요약" style={{ padding: '16px 16px 4px' }}>
        <div style={{ marginBottom: 12 }}><MonthNav /></div>
        <p className="mono" style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--fg-3)' }}><span className="c-green">$</span> summary --month {period}</p>
        <div className="sum3">
          <div className="sum-card"><div className="k">수입</div><div className="v c-blue">+{won(sums.in)}<span className="u">원</span></div></div>
          <div className="sum-card"><div className="k">지출</div><div className="v c-orange">-{won(sums.out)}<span className="u">원</span></div></div>
          <div className="sum-card"><div className="k">고정지출</div><div className="v c-orange">-{won(sums.fixed)}<span className="u">원</span></div></div>
        </div>
      </section>

      <div style={{ margin: '12px 16px 0' }}><EntryForm /></div>

      <section aria-label="최근 내역" style={{ padding: '20px 16px 0', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700 }}>{all ? '전체 내역' : '최근 내역'}</h2>
          {rows && <span className="mono" style={{ fontSize: 12, color: 'var(--fg-3)' }}>이 달 {rows.length}건</span>}
        </div>
        {rows === null && <div className="card empty">loading…</div>}
        {rows && rows.length === 0 && <div className="card empty">이 달의 기록이 없어요. 위에서 첫 내역을 등록해 보세요.</div>}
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
        {rows && rows.length > 6 && (
          <button className="ghost" onClick={() => setAll((a) => !a)} style={{ color: 'var(--blue)' }}>
            {all ? '최근 내역만 보기' : `전체 내역 보기 (${rows.length}건)`}
          </button>
        )}
      </section>
    </main>
  );
}

const dayLabel = (date) => { const [, m, d] = date.split('-'); return `${+m}월 ${+d}일`; };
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
function LedgerDesktop({ L }) {
  const { rows, sums, period } = L;
  const [ftype, setFtype] = useState('all');
  const [q, setQ] = useState('');

  const list = useMemo(() => {
    const qq = q.trim().toLowerCase();
    const qt = qq.replace(/^#+/, ''); // "#여행" 처럼 # 을 붙여 검색해도 태그와 일치
    return (rows || []).filter((t) =>
      (ftype === 'all' || (ftype === 'fixed' ? L.isFixed(t) : t.type === ftype)) &&
      (!qq || (t.memo || '').toLowerCase().includes(qq) || L.catName(t).toLowerCase().includes(qq) ||
        (qt && (t.tags || []).some((x) => x.toLowerCase().includes(qt)))));
  }, [rows, ftype, q, L]);

  return (
    <main className="page page-wide">
      <div className="ledger-desk">
        <EntryForm desktop />
        <section aria-label="내역" className="list">
          <MonthNav />
          <div className="sum4">
            <div className="sum-card"><div className="k">수입</div><div className="v c-blue">+{won(sums.in)}원</div></div>
            <div className="sum-card"><div className="k">지출</div><div className="v c-orange">-{won(sums.out)}원</div></div>
            <div className="sum-card"><div className="k">고정지출</div><div className="v c-orange">-{won(sums.fixed)}원</div></div>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
            <p className="mono" style={{ margin: 0, fontSize: 13, color: 'var(--fg-3)' }}>
              <span className="c-green">$</span> ledger ls --month {period} <span className="c-2">· {list.length}건</span>
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="lbl">유형</span>
                <select className="inp" style={{ width: 'auto', height: 40 }} value={ftype} onChange={(e) => setFtype(e.target.value)}>
                  <option value="all">전체</option><option value="out">지출</option><option value="in">수입</option><option value="move">이체</option><option value="fixed">고정지출</option>
                </select>
              </label>
              <input className="inp" aria-label="메모 · 해시태그 검색" placeholder="grep 메모 · #태그…" style={{ width: 200, height: 40 }} value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>

          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>날짜</th><th>카테고리</th><th>유형</th><th>자산</th><th style={{ textAlign: 'right' }}>금액</th><th>메모 · 태그</th><th><span className="sr-only">수정 · 삭제</span></th></tr>
              </thead>
              <tbody>
                {rows === null && <tr><td colSpan={7} className="empty">loading…</td></tr>}
                {rows && list.length === 0 && <tr><td colSpan={7} className="empty mono">$ grep: 일치하는 내역이 없습니다</td></tr>}
                {list.map((t) => (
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
        </section>
      </div>
    </main>
  );
}
