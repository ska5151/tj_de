import { useMemo, useState } from 'react';
import { useData, useFixedTxIds, useTransactions } from '../lib/store';
import { periodLabel, periodOf, periodRange, shiftPeriod, won } from '../lib/format';
import { MonthNav } from '../components/ui';

export default function Dashboard() {
  const { period, startDay, categories, catMap } = useData();
  const [mode, setMode] = useState('cat');
  const first = shiftPeriod(period, -5);
  const { rows: allRows, error } = useTransactions(periodRange(first, startDay).start, periodRange(period, startDay).end);
  const fixedIds = useFixedTxIds();

  const v = useMemo(() => {
    if (!allRows || !fixedIds) return null;
    // 고정관리 체크로 등록된 고정지출 내역은 모든 집계에서 제외
    const rows = allRows.filter((t) => !fixedIds.has(t.id));
    const excluded = allRows.filter((t) => fixedIds.has(t.id) && periodOf(t.date, startDay) === period);
    const fixedOut = { n: excluded.length, amt: excluded.reduce((s, t) => s + Number(t.amount), 0) };
    const keys = Array.from({ length: 6 }, (_, i) => shiftPeriod(first, i));
    const outBy = Object.fromEntries(keys.map((k) => [k, 0]));
    const cur = [];
    rows.forEach((t) => {
      const k = periodOf(t.date, startDay);
      if (t.type === 'out' && k in outBy) outBy[k] += Number(t.amount);
      if (k === period) cur.push(t);
    });

    const spend = outBy[period];
    const prev = outBy[keys[4]];
    const outCats = categories.filter((c) => c.type === 'out');
    const budgetTotal = outCats.reduce((s, c) => s + Number(c.budget || 0), 0);

    // 카테고리별
    const byCat = {};
    cur.filter((t) => t.type === 'out').forEach((t) => {
      const id = t.category_id || 'none';
      byCat[id] = (byCat[id] || 0) + Number(t.amount);
    });
    const catRows = [
      ...outCats.map((c) => ({ name: c.name, amt: byCat[c.id] || 0, budget: Number(c.budget || 0) })),
      ...(byCat.none ? [{ name: '미분류', amt: byCat.none, budget: 0 }] : []),
    ]
      .filter((c) => c.amt > 0 || c.budget > 0)
      .sort((a, b) => b.amt - a.amt || b.budget - a.budget);
    const catMax = Math.max(1, ...catRows.map((c) => Math.max(c.amt, c.budget)));

    // 구분별
    const kinds = ['in', 'out', 'move'].map((type) => {
      const list = cur.filter((t) => t.type === type);
      const amt = list.reduce((s, t) => s + Number(t.amount), 0);
      const names = [...new Set(list.map((t) => catMap[t.category_id]?.name).filter(Boolean))];
      const sub = list.length === 0 ? '내역 없음'
        : type === 'out' ? `${list.length}건`
        : `${names.slice(0, 3).join(' · ') || '미분류'} ${list.length}건`;
      return { type, amt, sub };
    });
    const kindMax = Math.max(1, ...kinds.map((k) => k.amt));
    const income = kinds[0].amt;

    const trend = keys.map((k) => {
      const label = periodLabel(k, startDay);
      return { k, label, m: Number(label.slice(5)), v: outBy[k], cur: k === period };
    });
    const tmax = Math.max(1, ...trend.map((t) => t.v));

    return { spend, prev, budgetTotal, catRows, catMax, kinds, kindMax, net: income - spend, trend, tmax, fixedOut };
  }, [allRows, fixedIds, first, period, startDay, categories, catMap]);

  if (error) return <p className="err" style={{ padding: 16 }}>[fail] {error}</p>;

  const diff = v ? v.spend - v.prev : 0;
  const KIND = { in: ['수입', 'var(--blue)'], out: ['지출', 'var(--orange)'], move: ['이체', 'var(--purple)'] };

  return (
    <main className="page">
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <MonthNav />

        <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 14, color: 'var(--fg-2)' }}>이번 달 지출</span>
          <span className="mono c-orange" style={{ fontSize: 30, fontWeight: 700 }}>
            {won(v?.spend)}<span style={{ fontSize: 17, color: 'var(--fg-2)', fontWeight: 500 }}>원</span>
          </span>
          <span style={{ fontSize: 13, color: 'var(--fg-2)', lineHeight: 1.6 }}>
            전월 대비{' '}
            <span className="mono" style={{ color: diff <= 0 ? 'var(--blue)' : 'var(--orange)', fontWeight: 700 }}>
              {diff === 0 ? '― 0원' : (diff < 0 ? '▼ ' : '▲ ') + won(Math.abs(diff)) + '원'}
            </span>
            {v?.budgetTotal > 0 && (
              <> · 예산 {won(v.budgetTotal)}원 중 <span className="mono c-fg">{Math.round((v.spend / v.budgetTotal) * 100)}%</span></>
            )}
          </span>
          <span className="mono" style={{ fontSize: 12, color: 'var(--fg-3)' }}>
            <span className="c-green">#</span> 고정지출 제외{v?.fixedOut.n ? ` · 이번 달 ${v.fixedOut.n}건 ${won(v.fixedOut.amt)}원` : ''}
          </span>
        </div>

        <div role="tablist" aria-label="집계 기준" className="seg on-panel" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          {[['cat', '카테고리별'], ['kind', '구분별']].map(([id, label]) => (
            <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'on' : ''} style={mode === id ? { color: 'var(--fg)' } : undefined} onClick={() => setMode(id)}>{label}</button>
          ))}
        </div>

        {!v && <div className="card empty">loading…</div>}

        {v && mode === 'cat' && (
          <section className="card pad" aria-label="카테고리별 지출" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>카테고리별 지출</h2>
              <span style={{ fontSize: 12, color: 'var(--fg-3)' }}>막대 = 사용 / 선 = 예산</span>
            </div>
            {v.catRows.length === 0 && <p className="c-3" style={{ margin: 0, fontSize: 14 }}>이 달의 지출 내역이 없어요.</p>}
            {v.catRows.map((c) => {
              const over = c.budget > 0 && c.amt > c.budget;
              const pct = c.budget > 0 ? Math.round((c.amt / c.budget) * 100) : null;
              return (
                <div key={c.name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <span style={{ fontSize: 15, fontWeight: 600 }}>{c.name}</span>
                    <span className="mono" style={{ fontSize: 14, fontWeight: 700 }}>{won(c.amt)}원</span>
                  </div>
                  <div aria-hidden="true" style={{ position: 'relative', height: 10, background: 'var(--raised)', borderRadius: 5 }}>
                    <div style={{ height: 10, borderRadius: 5, background: over ? 'var(--orange)' : 'var(--blue)', width: Math.min(100, (c.amt / v.catMax) * 100).toFixed(1) + '%' }} />
                    {c.budget > 0 && (
                      <div style={{ position: 'absolute', top: -3, width: 2, height: 16, borderRadius: 1, background: 'var(--fg)', left: `calc(${((c.budget / v.catMax) * 100).toFixed(1)}% - 1px)` }} />
                    )}
                  </div>
                  <div className="mono" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--fg-3)' }}>
                    <span>{c.budget > 0 ? `예산 ${won(c.budget)}원` : '예산 없음'}</span>
                    {pct !== null && <span style={over ? { color: 'var(--orange)', fontWeight: 700 } : { color: 'var(--fg-2)' }}>{over ? `예산 초과 ${pct}%` : `${pct}%`}</span>}
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {v && mode === 'kind' && (
          <section className="card pad" aria-label="구분별 금액" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>구분별 금액</h2>
            {v.kinds.map((k) => (
              <div key={k.type} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <span style={{ fontSize: 15, fontWeight: 600 }}>{KIND[k.type][0]}</span>
                  <span className="mono" style={{ fontSize: 15, fontWeight: 700, color: KIND[k.type][1] }}>{won(k.amt)}원</span>
                </div>
                <div aria-hidden="true" style={{ height: 12, background: 'var(--raised)', borderRadius: 6, overflow: 'hidden' }}>
                  <div style={{ height: 12, borderRadius: 6, background: KIND[k.type][1], width: ((k.amt / v.kindMax) * 100).toFixed(1) + '%' }} />
                </div>
                <span style={{ fontSize: 12, color: 'var(--fg-3)' }}>{k.sub}</span>
              </div>
            ))}
            <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 14, color: 'var(--fg-2)' }}>순수익 (수입 − 지출)</span>
              <span className="mono" style={{ fontSize: 15, fontWeight: 700, color: v.net >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {(v.net >= 0 ? '+' : '-') + won(Math.abs(v.net))}원
              </span>
            </div>
          </section>
        )}

        {v && (
          <section className="card pad" aria-label="최근 6개월 지출 추이" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>최근 6개월 지출</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,minmax(0,1fr))', gap: 8, alignItems: 'end', height: 160 }}>
              {v.trend.map((t) => (
                <div key={t.k} title={`${t.label} · ${won(t.v)}원`} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', gap: 6, height: 160 }}>
                  <span className="mono" style={{ fontSize: 11, color: 'var(--fg-2)', whiteSpace: 'nowrap' }}>{t.v >= 10000 ? Math.round(t.v / 10000) + '만' : won(t.v)}</span>
                  <div style={{ width: '100%', borderRadius: '4px 4px 0 0', height: Math.max(2, Math.round((t.v / v.tmax) * 120)), background: t.cur ? 'var(--orange)' : 'var(--line-dash)' }} />
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6,minmax(0,1fr))', gap: 8 }}>
              {v.trend.map((t) => (
                <span key={t.k} className="mono" style={{ textAlign: 'center', fontSize: 12, ...(t.cur ? { color: 'var(--fg)', fontWeight: 700 } : { color: 'var(--fg-3)' }) }}>{t.m}월</span>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
