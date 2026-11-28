import { useEffect, useMemo, useState } from 'react';
import { useData, useIsFixed, useTransactions } from '../lib/store';
import { daysBetween, parseYmd, periodLabel, periodOf, periodRange, shiftPeriod, today, TYPE_LABEL, won } from '../lib/format';
import { MonthNav } from '../components/ui';

const MODES = [['cat', '카테고리'], ['asset', '자산'], ['tag', '해시태그'], ['kind', '구분']];
const KIND = {
  in: ['수입', 'var(--blue)'],
  out: ['지출', 'var(--orange)'],
  fixed: ['고정지출', 'var(--orange)'],
  move: ['이체', 'var(--purple)'],
};
// 기본값을 '제외'로 바꾸면서 키를 새로 둠 (이전 키에는 첫 방문 때 '포함'이 저장돼 있어 새 기본값이 안 먹힘)
const EX_KEY = 'dash.excludeFixed.v2';
const sum = (list) => list.reduce((s, t) => s + Number(t.amount), 0);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 100) : 0);

export default function Dashboard() {
  const { period, startDay, categories, catMap, assets, assetMap } = useData();
  const [mode, setMode] = useState('cat');
  const [open, setOpen] = useState(null); // 펼친 항목 `${mode}:${key}`
  // 고정지출 제외 여부 (기기에 기억, 기본 = 제외)
  const [exFixed, setExFixed] = useState(() => localStorage.getItem(EX_KEY) !== '0');
  useEffect(() => { localStorage.setItem(EX_KEY, exFixed ? '1' : '0'); }, [exFixed]);

  const first = shiftPeriod(period, -5);
  const { rows: allRows, error } = useTransactions(periodRange(first, startDay).start, periodRange(period, startDay).end);
  const isFixed = useIsFixed();

  const v = useMemo(() => {
    if (!allRows || !isFixed) return null;
    const rows = exFixed ? allRows.filter((t) => !isFixed(t)) : allRows;
    const fixedCur = allRows.filter((t) => isFixed(t) && periodOf(t.date, startDay) === period);
    const fixedInfo = { n: fixedCur.length, amt: sum(fixedCur) };

    // 무지출일 — 고정지출을 뺀 지출이 한 건도 없는 날 (토글과 무관하게 항상 고정지출 제외)
    // 진행 중인 달은 오늘까지, 지난 달은 기간 전체, 다가올 달은 0일
    const range = periodRange(period, startDay);
    const until = today() < range.end ? today() : range.end;
    const elapsed = until < range.start ? 0 : daysBetween(parseYmd(range.start), parseYmd(until)) + 1;
    const spentDays = new Set(
      allRows.filter((t) => t.type === 'out' && !isFixed(t) && t.date >= range.start && t.date <= until).map((t) => t.date),
    );
    const noSpend = { days: elapsed - spentDays.size, elapsed, ongoing: until < range.end };

    const keys = Array.from({ length: 6 }, (_, i) => shiftPeriod(first, i));
    const outBy = Object.fromEntries(keys.map((k) => [k, 0]));
    const cur = [];
    rows.forEach((t) => {
      const k = periodOf(t.date, startDay);
      if (t.type === 'out' && k in outBy) outBy[k] += Number(t.amount);
      if (k === period) cur.push(t);
    });
    const curOut = cur.filter((t) => t.type === 'out');

    const spend = outBy[period];
    const prev = outBy[keys[4]];
    const outCats = categories.filter((c) => c.type === 'out');
    const budgetTotal = outCats.reduce((s, c) => s + Number(c.budget || 0), 0);

    // 카테고리별 (지출)
    const byCat = {};
    curOut.forEach((t) => {
      const id = catMap[t.category_id] ? t.category_id : 'none';
      (byCat[id] ||= []).push(t);
    });
    const catRows = [
      ...outCats.map((c) => ({ key: c.id, name: c.name, items: byCat[c.id] || [], budget: Number(c.budget || 0) })),
      { key: 'none', name: '미분류', items: byCat.none || [], budget: 0 },
    ]
      .map((r) => ({ ...r, amt: sum(r.items) }))
      .filter((r) => r.amt > 0 || r.budget > 0)
      .sort((a, b) => b.amt - a.amt || b.budget - a.budget);

    // 자산별 (지출, 수입은 보조 표시)
    const assetKey = (t) => (assetMap[t.asset_id] ? t.asset_id : 'none');
    const outByAsset = {};
    const inByAsset = {};
    curOut.forEach((t) => (outByAsset[assetKey(t)] ||= []).push(t));
    cur.filter((t) => t.type === 'in').forEach((t) => { inByAsset[assetKey(t)] = (inByAsset[assetKey(t)] || 0) + Number(t.amount); });
    const assetRows = [
      ...assets.map((a) => ({ key: a.id, name: a.name })),
      { key: 'none', name: '자산 미지정' },
    ]
      .map((r) => ({ ...r, items: outByAsset[r.key] || [], amt: sum(outByAsset[r.key] || []), inc: inByAsset[r.key] || 0 }))
      .filter((r) => r.amt > 0 || r.inc > 0)
      .sort((a, b) => b.amt - a.amt || b.inc - a.inc);

    // 해시태그별 (지출) — 태그가 여러 개인 내역은 태그마다 합산
    const byTag = new Map();
    const untagged = [];
    curOut.forEach((t) => {
      if (!t.tags?.length) untagged.push(t);
      else t.tags.forEach((x) => { if (!byTag.has(x)) byTag.set(x, []); byTag.get(x).push(t); });
    });
    const tagRows = [...byTag.entries()]
      .map(([name, items]) => ({ key: name, name: '#' + name, items, amt: sum(items) }))
      .sort((a, b) => b.amt - a.amt || a.name.localeCompare(b.name));
    if (untagged.length) tagRows.push({ key: '\0none', name: '태그 없음', items: untagged, amt: sum(untagged), dim: true });

    // 구분별 — 고정지출을 포함하면 지출과 따로 표시
    const catNames = (list) => [...new Set(list.map((t) => catMap[t.category_id]?.name).filter(Boolean))];
    const kinds = [
      ['in', cur.filter((t) => t.type === 'in')],
      ['out', curOut.filter((t) => !isFixed(t))],
      ...(exFixed ? [] : [['fixed', curOut.filter(isFixed)]]),
      ['move', cur.filter((t) => t.type === 'move')],
    ].map(([type, list]) => ({
      key: type,
      amt: sum(list),
      sub: list.length === 0 ? '내역 없음'
        : type === 'out' || type === 'fixed' ? `${list.length}건`
        : `${catNames(list).slice(0, 3).join(' · ') || '미분류'} ${list.length}건`,
    }));
    const income = kinds[0].amt;

    const trend = keys.map((k) => {
      const label = periodLabel(k, startDay);
      return { k, label, m: Number(label.slice(5)), v: outBy[k], cur: k === period };
    });
    const tmax = Math.max(1, ...trend.map((t) => t.v));

    return { spend, prev, budgetTotal, catRows, assetRows, tagRows, kinds, net: income - spend, trend, tmax, fixedInfo, noSpend, isFixed };
  }, [allRows, isFixed, exFixed, first, period, startDay, categories, catMap, assets, assetMap]);

  if (error) return <p className="err" style={{ padding: 16 }}>[fail] {error}</p>;

  const diff = v ? v.spend - v.prev : 0;
  const maxOf = (list) => Math.max(1, ...list.map((r) => Math.max(r.amt, r.budget || 0)));
  const rowProps = (r) => ({
    items: r.items,
    open: open === `${mode}:${r.key}`,
    onToggle: () => setOpen((o) => (o === `${mode}:${r.key}` ? null : `${mode}:${r.key}`)),
    ctx: { catMap, isFixed: v.isFixed },
  });

  return (
    <main className="page">
      <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14 }}>
        <MonthNav />

        <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 14, color: 'var(--fg-2)' }}>이번 달 지출{exFixed ? ' (고정지출 제외)' : ''}</span>
          <span className="mono c-orange" style={{ fontSize: 30, fontWeight: 700 }}>
            {won(v?.spend)}<span style={{ fontSize: 17, color: 'var(--fg-2)', fontWeight: 500 }}>원</span>
          </span>
          <span style={{ fontSize: 13, color: 'var(--fg-2)', lineHeight: 1.6 }}>
            전월 대비{' '}
            <span className="mono" style={{ color: diff <= 0 ? 'var(--blue)' : 'var(--orange)', fontWeight: 700 }}>
              {diff === 0 ? '― 0원' : (diff < 0 ? '▼ ' : '▲ ') + won(Math.abs(diff)) + '원'}
            </span>
            {v?.budgetTotal > 0 && (
              <> · 예산 {won(v.budgetTotal)}원 중 <span className="mono c-fg">{pct(v.spend, v.budgetTotal)}%</span></>
            )}
          </span>
          <div style={{ borderTop: '1px solid var(--line-soft)', marginTop: 4, paddingTop: 8, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '4px 12px' }}>
            <label className="chk">
              <input type="checkbox" checked={exFixed} onChange={(e) => setExFixed(e.target.checked)} />
              고정지출 제외
            </label>
            <span className="mono" style={{ fontSize: 12, color: 'var(--fg-3)' }}>
              {v?.fixedInfo.n ? `이번 달 고정지출 ${v.fixedInfo.n}건 ${won(v.fixedInfo.amt)}원` : '이번 달 고정지출 없음'}
            </span>
          </div>
          {v && v.noSpend.elapsed > 0 && (
            <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 8, display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: '4px 12px' }}>
              <span style={{ fontSize: 14, color: 'var(--fg-2)' }}>
                무지출일 <span className="mono c-green" style={{ fontSize: 16, fontWeight: 700 }}>{v.noSpend.days}일</span>
              </span>
              <span className="mono" style={{ fontSize: 12, color: 'var(--fg-3)' }}>
                {v.noSpend.ongoing ? `오늘까지 ${v.noSpend.elapsed}일 중` : `${v.noSpend.elapsed}일 중`} · 고정지출 제외
              </span>
            </div>
          )}
        </div>

        <div role="tablist" aria-label="집계 기준" className="seg on-panel" style={{ gridTemplateColumns: `repeat(${MODES.length},minmax(0,1fr))` }}>
          {MODES.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'on' : ''} style={mode === id ? { color: 'var(--fg)', fontSize: 14 } : { fontSize: 14 }} onClick={() => setMode(id)}>{label}</button>
          ))}
        </div>

        {!v && <div className="card empty">loading…</div>}

        {v && mode === 'cat' && (
          <Section title="카테고리별 지출" hint="막대 = 사용 / 선 = 예산" empty={v.catRows.length === 0 && '이 달의 지출 내역이 없어요.'}>
            {v.catRows.map((r) => {
              const over = r.budget > 0 && r.amt > r.budget;
              return (
                <BarRow key={r.key} {...rowProps(r)} name={r.name} amt={r.amt} max={maxOf(v.catRows)} budget={r.budget}
                  color={over ? 'var(--orange)' : 'var(--blue)'}
                  left={r.budget > 0 ? `예산 ${won(r.budget)}원` : '예산 없음'}
                  right={r.budget > 0 && (over ? `예산 초과 ${pct(r.amt, r.budget)}%` : `${pct(r.amt, r.budget)}%`)}
                  rightStyle={over ? { color: 'var(--orange)', fontWeight: 700 } : undefined} />
              );
            })}
          </Section>
        )}

        {v && mode === 'asset' && (
          <Section title="자산별 지출" hint="누르면 내역 보기" empty={v.assetRows.length === 0 && '이 달의 내역이 없어요.'}>
            {v.assetRows.map((r) => (
              <BarRow key={r.key} {...rowProps(r)} name={r.name} amt={r.amt} max={maxOf(v.assetRows)} color="var(--orange)"
                left={`${r.items.length}건 · 지출의 ${pct(r.amt, v.spend)}%`}
                right={r.inc > 0 && `수입 +${won(r.inc)}원`} rightStyle={{ color: 'var(--blue)' }} />
            ))}
          </Section>
        )}

        {v && mode === 'tag' && (
          <Section title="해시태그별 지출" hint="태그가 여러 개면 각각 합산" empty={v.tagRows.length === 0 && '이 달의 지출 내역이 없어요.'}>
            {v.tagRows.length > 0 && v.tagRows.every((r) => r.dim) && (
              <p className="c-3" style={{ margin: 0, fontSize: 13 }}>가계부에서 내역에 #해시태그를 달면 여기서 모아 볼 수 있어요.</p>
            )}
            {v.tagRows.map((r) => (
              <BarRow key={r.key} {...rowProps(r)} name={r.name} amt={r.amt} max={maxOf(v.tagRows)} dim={r.dim}
                color={r.dim ? 'var(--line-dash)' : 'var(--blue)'}
                left={`${r.items.length}건`} right={`지출의 ${pct(r.amt, v.spend)}%`} />
            ))}
          </Section>
        )}

        {v && mode === 'kind' && (
          <Section title="구분별 금액">
            {v.kinds.map((k) => (
              <BarRow key={k.key} name={KIND[k.key][0]} amt={k.amt} max={maxOf(v.kinds)} color={KIND[k.key][1]} amtColor={KIND[k.key][1]} left={k.sub} />
            ))}
            <div style={{ borderTop: '1px solid var(--line-soft)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 14, color: 'var(--fg-2)' }}>순수익 (수입 − 지출{exFixed ? '' : ' − 고정지출'})</span>
              <span className="mono" style={{ fontSize: 15, fontWeight: 700, color: v.net >= 0 ? 'var(--green)' : 'var(--red)' }}>
                {(v.net >= 0 ? '+' : '-') + won(Math.abs(v.net))}원
              </span>
            </div>
          </Section>
        )}

        {v && (
          <section className="card pad" aria-label="최근 6개월 지출 추이" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
              최근 6개월 지출{exFixed && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--fg-3)' }}> · 고정지출 제외</span>}
            </h2>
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

function Section({ title, hint, empty, children }) {
  return (
    <section className="card pad" aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{title}</h2>
        {hint && <span style={{ fontSize: 12, color: 'var(--fg-3)' }}>{hint}</span>}
      </div>
      {empty && <p className="c-3" style={{ margin: 0, fontSize: 14 }}>{empty}</p>}
      {children}
    </section>
  );
}

/** 막대 한 줄. items 가 있으면 눌러서 해당 내역을 펼쳐 볼 수 있음 */
function BarRow({ name, amt, max, color, amtColor, budget = 0, left, right, rightStyle, dim, items, open, onToggle, ctx }) {
  const can = items?.length > 0;
  const body = (
    <>
      <span style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span className="bar-name" style={{ fontSize: 15, fontWeight: 600, color: dim ? 'var(--fg-3)' : undefined, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {can && <span aria-hidden="true" className="mono c-3" style={{ fontSize: 11, marginRight: 6 }}>{open ? '▾' : '▸'}</span>}
          {name}
        </span>
        <span className="mono" style={{ fontSize: 14, fontWeight: 700, color: amtColor, whiteSpace: 'nowrap' }}>{won(amt)}원</span>
      </span>
      <span aria-hidden="true" style={{ display: 'block', position: 'relative', height: 10, background: 'var(--raised)', borderRadius: 5 }}>
        <span style={{ display: 'block', height: 10, borderRadius: 5, background: color, width: Math.min(100, (amt / max) * 100).toFixed(1) + '%' }} />
        {budget > 0 && (
          <span style={{ position: 'absolute', top: -3, width: 2, height: 16, borderRadius: 1, background: 'var(--fg)', left: `calc(${((budget / max) * 100).toFixed(1)}% - 1px)` }} />
        )}
      </span>
      {(left || right) && (
        <span className="mono" style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12, color: 'var(--fg-3)' }}>
          <span>{left}</span>
          {right && <span style={{ color: 'var(--fg-2)', ...rightStyle }}>{right}</span>}
        </span>
      )}
    </>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {can
        ? <button type="button" className="bar-row" aria-expanded={open} onClick={onToggle}>{body}</button>
        : <div className="bar-row">{body}</div>}
      {can && open && (
        <ul className="bar-items">
          {items.map((t) => (
            <li key={t.id}>
              <span className="d">{t.date.slice(5)}</span>
              <span className="m">
                <span style={{ color: 'var(--fg)' }}>{ctx.catMap[t.category_id]?.name ?? TYPE_LABEL[t.type]}</span>
                {t.memo && ' · ' + t.memo}
                {t.tags?.length > 0 && <span className="tags"> {t.tags.map((x) => '#' + x).join(' ')}</span>}
              </span>
              {ctx.isFixed(t) && <span className="fx-tag">고정</span>}
              <span className="a c-orange">{won(t.amount)}원</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
