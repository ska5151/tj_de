import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useData, useIsFixed, useTransactions } from '../lib/store';
import { budgetLevel, daysBetween, DOW, LEVEL_TAG, parseYmd, periodLabel, periodOf, periodRange, shiftPeriod, today, TYPE_LABEL, won, wonShort, ymd } from '../lib/format';
import { Empty, MonthNav } from '../components/ui';

const MODES = [['cat', '카테고리'], ['asset', '자산'], ['tag', '해시태그'], ['kind', '구분']];
// 구분별 [이름, 색(tone)] — 색 규칙은 styles.css 의 --c-* 토큰
const KIND = {
  in: ['수입', 'in'],
  out: ['지출', 'out'],
  fixed: ['고정지출', 'fixed'],
  move: ['이체', 'move'],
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

    // 지출 달력 — '고정지출 제외' 체크에 따름 (체크 해제 시 고정지출 포함)
    const now = today();
    const byDay = {};
    rows.forEach((t) => {
      if (t.type === 'out' && t.date >= range.start && t.date <= range.end) (byDay[t.date] ||= []).push(t);
    });
    const cells = [];
    for (const d = parseYmd(range.start); ymd(d) <= range.end; d.setDate(d.getDate() + 1)) {
      const date = ymd(d);
      const items = byDay[date] || [];
      cells.push({ date, day: d.getDate(), month: d.getMonth() + 1, dow: d.getDay(), items, amt: sum(items), future: date > now, today: date === now });
    }
    // 진하기 4단계 — 지출한 날들의 사분위 기준 (하루 큰 지출이 있어도 나머지 날이 다 옅어지지 않게)
    const amts = cells.map((c) => c.amt).filter((a) => a > 0).sort((a, b) => a - b);
    const q = (p) => amts[Math.min(amts.length - 1, Math.floor(amts.length * p))];
    const cuts = amts.length ? [q(0.25), q(0.5), q(0.75)] : [];
    cells.forEach((c) => { c.lv = c.amt > 0 ? 1 + cuts.filter((x) => c.amt > x).length : 0; });
    const cal = { cells, lead: cells[0]?.dow ?? 0 };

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

    // 전월 대비 — 진행 중인 달은 지난달의 같은 기간(오늘까지 지난 일수만큼)과 비교해야 공정
    // 예) 이번 달 10일째 → 지난달 1~10일째 지출과 비교. 지난 달을 볼 땐 지난달 전체와 비교
    const prevRange = periodRange(keys[4], startDay);
    let cutoff = prevRange.end;
    if (noSpend.ongoing && noSpend.elapsed > 0) {
      const c = parseYmd(prevRange.start);
      c.setDate(c.getDate() + noSpend.elapsed - 1);
      if (ymd(c) < cutoff) cutoff = ymd(c);
    }
    const sameTerm = noSpend.ongoing && cutoff < prevRange.end;
    const prevOut = rows.filter((t) => t.type === 'out' && periodOf(t.date, startDay) === keys[4] && t.date <= cutoff);
    const prevCmp = sum(prevOut);
    const prevByCat = {};
    prevOut.forEach((t) => {
      const id = catMap[t.category_id] ? t.category_id : 'none';
      prevByCat[id] = (prevByCat[id] || 0) + Number(t.amount);
    });
    const cmp = { prev: prevCmp, full: prev, sameTerm, diff: spend - prevCmp };
    const outCats = categories.filter((c) => c.type === 'out');
    const budgetTotal = outCats.reduce((s, c) => s + Number(c.budget || 0), 0);

    // 하루 사용 가능 금액 — (예산 − 이번 달 지출) ÷ 오늘 포함 남은 일수. 지난 달은 표시 안 함
    const from = now < range.start ? range.start : now;
    const left = from <= range.end ? daysBetween(parseYmd(from), parseYmd(range.end)) + 1 : 0;
    const allowance = budgetTotal > 0 && left > 0
      ? { left, remain: budgetTotal - spend, perDay: Math.max(0, Math.floor((budgetTotal - spend) / left)) }
      : null;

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
      .map((r) => ({ ...r, amt: sum(r.items), prev: prevByCat[r.key] || 0 }))
      .filter((r) => r.amt > 0 || r.budget > 0 || r.prev > 0)
      .sort((a, b) => b.amt - a.amt || b.budget - a.budget || b.prev - a.prev);

    // 가장 많이 늘어난 / 줄어든 카테고리
    const byDiff = catRows.map((r) => ({ name: r.name, d: r.amt - r.prev })).sort((a, b) => b.d - a.d);
    cmp.up = byDiff[0]?.d > 0 ? byDiff[0] : null;
    cmp.down = byDiff.at(-1)?.d < 0 ? byDiff.at(-1) : null;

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

    return { spend, prev, cmp, budgetTotal, catRows, assetRows, tagRows, kinds, net: income - spend, trend, tmax, fixedInfo, noSpend, allowance, left, cal, isFixed, label: periodLabel(period, startDay) };
  }, [allRows, isFixed, exFixed, first, period, startDay, categories, catMap, assets, assetMap]);

  if (error) return <p className="err" style={{ padding: 16 }}>[fail] {error}</p>;

  const diff = v ? v.cmp.diff : 0;
  const cmpLabel = v?.cmp.sameTerm ? '지난달 같은 기간' : '전월';
  const maxOf = (list) => Math.max(1, ...list.map((r) => Math.max(r.amt, r.budget || 0)));
  const rowProps = (r) => ({
    items: r.items,
    open: open === `${mode}:${r.key}`,
    onToggle: () => setOpen((o) => (o === `${mode}:${r.key}` ? null : `${mode}:${r.key}`)),
    ctx: { catMap, isFixed: v.isFixed },
  });
  const ls = (by) => `stats ~/${v.label} --by ${by}`;

  return (
    <main className="page">
      <div className="dash">
        <MonthNav />

        <section className="card pad hero" aria-label="이번 달 지출">
          <span className="hero-k">이번 달 지출{exFixed ? ' (고정지출 제외)' : ''}</span>
          <span className="hero-v">{won(v?.spend)}<small>원</small></span>
          <span className="hero-sub">
            {cmpLabel} 대비{' '}
            <span className={'mono b ' + (diff > 0 ? 'c-fail' : diff < 0 ? 'c-ok' : 'c-2')}>
              {diff === 0 ? '― 0원' : (diff < 0 ? '▼ ' : '▲ ') + won(Math.abs(diff)) + '원'}
              {diff !== 0 && v?.cmp.prev > 0 && ` (${diff > 0 ? '+' : ''}${pct(diff, v.cmp.prev)}%)`}
            </span>
            {v?.cmp.sameTerm && <span className="c-3"> · 지난달 전체 {won(v.cmp.full)}원</span>}
          </span>
          {v && (v.cmp.up || v.cmp.down) && (
            <span className="hero-move">
              {v.cmp.up && <span>가장 늘어난 곳 <b className="c-fg">{v.cmp.up.name}</b> <span className="mono c-fail">+{won(v.cmp.up.d)}원</span></span>}
              {v.cmp.down && <span>가장 줄어든 곳 <b className="c-fg">{v.cmp.down.name}</b> <span className="mono c-ok">-{won(-v.cmp.down.d)}원</span></span>}
            </span>
          )}
          {v && <BudgetStatus spend={v.spend} budget={v.budgetTotal} />}
          <div className="hero-fx">
            <label className="chk">
              <input type="checkbox" checked={exFixed} onChange={(e) => setExFixed(e.target.checked)} />
              고정지출 제외
            </label>
            <span className="info">
              {v?.fixedInfo.n ? `이번 달 고정지출 ${v.fixedInfo.n}건 ${won(v.fixedInfo.amt)}원` : '이번 달 고정지출 없음'}
            </span>
          </div>
          {v && (v.allowance || v.noSpend.elapsed > 0) && (
            <div className="stat-row">
              {v.allowance && (
                <Stat label="하루 사용 가능" tone={v.allowance.remain >= 0 ? 'c-ok' : 'c-fail'}
                  value={<>{won(v.allowance.perDay)}<small>원</small></>}
                  sub={v.allowance.remain >= 0
                    ? `남은 ${v.allowance.left}일 · 잔여 ${won(v.allowance.remain)}원`
                    : `예산 ${won(-v.allowance.remain)}원 초과`} />
              )}
              {v.noSpend.elapsed > 0 && (
                <Stat label="무지출일" tone="c-ok" value={<>{v.noSpend.days}<small>일</small></>}
                  sub={`${v.noSpend.ongoing ? '오늘까지 ' : ''}${v.noSpend.elapsed}일 중 · 고정지출 제외`} />
              )}
            </div>
          )}
        </section>

        <div role="tablist" aria-label="집계 기준" className="seg on-panel cols sm" style={{ '--n': MODES.length }}>
          {MODES.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={mode === id} className={mode === id ? 'on' : ''} onClick={() => setMode(id)}>{label}</button>
          ))}
        </div>

        {!v && <div className="card empty">loading…</div>}

        {v && mode === 'cat' && (
          <Section title="카테고리별 지출" hint={`막대 = 사용 / 선 = 예산 / ▲▼ = ${cmpLabel} 대비`}
            empty={v.catRows.length === 0 && <Empty cmd={ls('category')} card={false}>이 달의 지출 내역이 없어요.</Empty>}>
            {v.catRows.map((r) => {
              const lv = budgetLevel(r.amt, r.budget);
              return (
                <BarRow key={r.key} {...rowProps(r)} name={r.name} amt={r.amt} max={maxOf(v.catRows)} budget={r.budget}
                  tone={lv || 'out'} delta={<Delta cur={r.amt} prev={r.prev} label={cmpLabel} />}
                  left={r.budget > 0 ? `예산 ${won(r.budget)}원 · ${pct(r.amt, r.budget)}%` : '예산 없음'}
                  right={lv && (lv === 'fail'
                    ? `${LEVEL_TAG.fail} ${won(r.amt - r.budget)}원 초과`
                    : `${lv === 'warn' ? LEVEL_TAG.warn + ' ' : ''}${won(r.budget - r.amt)}원 남음`)}
                  rightClass={lv === 'fail' ? 'c-fail b' : lv === 'warn' ? 'c-warn b' : 'c-ok'} />
              );
            })}
          </Section>
        )}

        {v && mode === 'asset' && (
          <Section title="자산별 지출" hint="누르면 내역 보기"
            empty={v.assetRows.length === 0 && <Empty cmd={ls('asset')} card={false}>이 달의 내역이 없어요.</Empty>}>
            {v.assetRows.map((r) => (
              <BarRow key={r.key} {...rowProps(r)} name={r.name} amt={r.amt} max={maxOf(v.assetRows)} tone="out"
                left={`${r.items.length}건 · 지출의 ${pct(r.amt, v.spend)}%`}
                right={r.inc > 0 && `수입 +${won(r.inc)}원`} rightClass="c-in" />
            ))}
          </Section>
        )}

        {v && mode === 'tag' && (
          <Section title="해시태그별 지출" hint="태그가 여러 개면 각각 합산"
            empty={v.tagRows.length === 0 && <Empty cmd={ls('tag')} card={false}>이 달의 지출 내역이 없어요.</Empty>}>
            {v.tagRows.length > 0 && v.tagRows.every((r) => r.dim) && (
              <p className="dsec-note">가계부에서 내역에 #해시태그를 달면 여기서 모아 볼 수 있어요.</p>
            )}
            {v.tagRows.map((r) => (
              <BarRow key={r.key} {...rowProps(r)} name={r.name} amt={r.amt} max={maxOf(v.tagRows)} dim={r.dim}
                tone={r.dim ? 'dim' : 'out'}
                left={`${r.items.length}건`} right={`지출의 ${pct(r.amt, v.spend)}%`} />
            ))}
          </Section>
        )}

        {v && mode === 'kind' && (
          <Section title="구분별 금액">
            {v.kinds.map((k) => (
              <BarRow key={k.key} name={KIND[k.key][0]} amt={k.amt} max={maxOf(v.kinds)} tone={KIND[k.key][1]} amtTone left={k.sub} />
            ))}
            <div className="net-row">
              <span className="hero-k">순수익 (수입 − 지출{exFixed ? '' : ' − 고정지출'})</span>
              <span className={'bar-amt ' + (v.net >= 0 ? 'c-ok' : 'c-fail')}>
                {(v.net >= 0 ? '+' : '-') + won(Math.abs(v.net))}원
              </span>
            </div>
          </Section>
        )}

        {v && <SpendCalendar cal={v.cal} catMap={catMap} isFixed={v.isFixed} exFixed={exFixed} />}

        {v && (
          <section className="card pad dsec" aria-label="최근 6개월 지출 추이">
            <h2 className="dsec-title">최근 6개월 지출{exFixed && <small> · 고정지출 제외</small>}</h2>
            <div className="trend">
              {v.trend.map((t) => (
                <div key={t.k} className={'trend-col' + (t.cur ? ' cur' : '')} title={`${t.label} · ${won(t.v)}원`}>
                  <span className="trend-v">{wonShort(t.v)}</span>
                  <div className="trend-bar" style={{ '--h': Math.round((t.v / v.tmax) * 120) + 'px' }} />
                  <span className="trend-m">{t.m}월</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

/** 예산 상태 — 로그 레벨 + 칸 나뉜 막대 (80% 미만 ok · 80% 이상 warn · 초과 fail) */
function BudgetStatus({ spend, budget }) {
  if (!(budget > 0)) {
    return (
      <div className="tlog">
        <div className="tlog-line"><span className="tlog-tag">[ -- ]</span><span className="tlog-msg c-3">예산 미설정</span></div>
        <div className="tlog-foot"><span>예산을 정하면 사용률·하루 사용 가능 금액이 보여요</span><Link to="/settings">설정 →</Link></div>
      </div>
    );
  }
  const lv = budgetLevel(spend, budget);
  const p = pct(spend, budget);
  const msg = lv === 'fail' ? `예산 초과 +${won(spend - budget)}원`
    : lv === 'warn' ? `80% 넘김 · ${won(budget - spend)}원 남음`
    : `예산 내 · ${won(budget - spend)}원 남음`;
  return (
    <div className={'tlog lv-' + lv}>
      <div className="tlog-line">
        <span className="tlog-tag">{LEVEL_TAG[lv]}</span>
        <span className="tlog-msg">{msg}</span>
        <span className="tlog-pct">{p}%</span>
      </div>
      <div className="tbar" role="meter" aria-label="예산 사용률" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, p)} aria-valuetext={`${p}%`}>
        <i style={{ '--w': Math.min(100, p) + '%' }} />
      </div>
      <div className="tlog-foot"><span>예산 {won(budget)}원</span><span>사용 {won(spend)}원</span></div>
    </div>
  );
}

/** 전월 대비 증감 배지 — ▲32% (늘어남 = 빨강) · ▼15% (줄어듦 = 초록) · 신규 · ―  */
function Delta({ cur, prev, label }) {
  const tip = `${label} ${won(prev)}원 → ${won(cur)}원`;
  if (prev === 0 && cur === 0) return null;
  const [cls, text] = prev === 0 ? ['new', '신규']
    : cur === prev ? ['same', '― 0%']
    : [cur > prev ? 'up' : 'down', `${cur > prev ? '▲' : '▼'}${Math.abs(pct(cur - prev, prev))}%`];
  return <span className={'bar-delta ' + cls} title={tip} aria-label={tip}>{text}</span>;
}

function Stat({ label, value, sub, tone }) {
  return (
    <div className="stat">
      <span className="stat-k">{label}</span>
      <span className={'stat-v mono ' + (tone || '')}>{value}</span>
      <span className="stat-s mono">{sub}</span>
    </div>
  );
}

/** 펼친 내역 목록 (막대 행 · 달력 공용) */
function TxItems({ items, catMap, isFixed, showDate = false, total, label }) {
  return (
    <ul className="bar-items" aria-label={label}>
      {items.map((t) => (
        <li key={t.id}>
          {showDate && <span className="d">{t.date.slice(5)}</span>}
          <span className="m">
            <span className="c-fg">{catMap[t.category_id]?.name ?? TYPE_LABEL[t.type]}</span>
            {t.memo && ' · ' + t.memo}
            {t.tags?.length > 0 && <span className="tags"> {t.tags.map((x) => '#' + x).join(' ')}</span>}
          </span>
          {isFixed(t) && <span className="fx-tag">고정</span>}
          <span className="a c-out">{won(t.amount)}원</span>
        </li>
      ))}
      {total}
    </ul>
  );
}

/** 일별 지출 달력 ('고정지출 제외' 체크에 따름). 진할수록 많이 쓴 날, 초록 점 = 지출 없는 날 */
function SpendCalendar({ cal, catMap, isFixed, exFixed }) {
  const [sel, setSel] = useState(null);
  const startDate = cal.cells[0]?.date;
  useEffect(() => setSel(null), [startDate]); // 달이 바뀌면 선택 해제
  const picked = cal.cells.find((c) => c.date === sel);

  return (
    <Section title="지출 달력" hint={`고정지출 ${exFixed ? '제외' : '포함'} · 누르면 내역`}>
      <div className="cal" aria-label="일별 지출">
        {DOW.map((d, i) => <span key={d} className={'cal-dow' + (i === 0 ? ' sun' : '')} aria-hidden="true">{d}</span>)}
        {Array.from({ length: cal.lead }, (_, i) => <span key={'e' + i} aria-hidden="true" />)}
        {cal.cells.map((c, i) => {
          const none = !c.future && c.items.length === 0;
          const cls = ['cal-cell', 'lv' + c.lv, c.future && 'future', c.today && 'today', sel === c.date && 'on'].filter(Boolean).join(' ');
          const tip = `${c.month}월 ${c.day}일 · ${c.items.length ? `${won(c.amt)}원 ${c.items.length}건` : none ? '무지출' : '내역 없음'}`;
          const body = (
            <>
              <span className="cal-d">{i === 0 || c.day === 1 ? `${c.month}/${c.day}` : c.day}</span>
              <span className="cal-a">{c.amt > 0 ? wonShort(c.amt) : none ? <span className="c-ok">●</span> : ''}</span>
            </>
          );
          return c.items.length
            ? <button key={c.date} type="button" className={cls} title={tip} aria-label={tip} aria-pressed={sel === c.date} onClick={() => setSel((s) => (s === c.date ? null : c.date))}>{body}</button>
            : <span key={c.date} className={cls} title={tip} aria-label={tip}>{body}</span>;
        })}
      </div>
      <div className="cal-legend mono" aria-hidden="true">
        <span>적음</span>
        {[1, 2, 3, 4].map((l) => <i key={l} className={'cal-cell lv' + l} />)}
        <span>많음</span>
        <span className="r"><span className="c-ok">●</span> {exFixed ? '무지출일' : '지출 없는 날'}</span>
      </div>
      {picked && (
        <TxItems items={picked.items} catMap={catMap} isFixed={isFixed} label={`${picked.month}월 ${picked.day}일 지출`}
          total={(
            <li className="total">
              <span className="m">{picked.month}/{picked.day} 합계 · {picked.items.length}건</span>
              <span className="a">{won(picked.amt)}원</span>
            </li>
          )} />
      )}
    </Section>
  );
}

function Section({ title, hint, empty, children }) {
  return (
    <section className="card pad dsec" aria-label={title}>
      <div className="dsec-head">
        <h2 className="dsec-title">{title}</h2>
        {hint && <span className="dsec-hint">{hint}</span>}
      </div>
      {empty}
      {children}
    </section>
  );
}

/**
 * 막대 한 줄. items 가 있으면 눌러서 해당 내역을 펼쳐 볼 수 있음
 * tone: 막대 색 (out · in · fixed · move · ok · warn · fail · dim), amtTone: 금액도 같은 색으로
 */
function BarRow({ name, amt, max, tone = 'out', amtTone, budget = 0, left, right, rightClass, dim, delta, items, open, onToggle, ctx }) {
  const can = items?.length > 0;
  const body = (
    <>
      <span className="bar-head">
        <span className={'bar-name' + (dim ? ' dim' : '')}>
          {can && <span aria-hidden="true" className="bar-caret">{open ? '▾' : '▸'}</span>}
          {name}
        </span>
        {delta}
        <span className="bar-amt">{won(amt)}원</span>
      </span>
      <span className="bar-track" aria-hidden="true">
        <span className="bar-fill" style={{ '--w': Math.min(100, (amt / max) * 100).toFixed(1) + '%' }} />
        {budget > 0 && <span className="bar-budget" style={{ '--x': ((budget / max) * 100).toFixed(1) + '%' }} />}
      </span>
      {(left || right) && (
        <span className="bar-foot">
          <span>{left}</span>
          {right && <span className={'r ' + (rightClass || '')}>{right}</span>}
        </span>
      )}
    </>
  );

  return (
    <div className={`bar-wrap tone-${tone}` + (amtTone ? ' amt-tone' : '')}>
      {can
        ? <button type="button" className="bar-row" aria-expanded={open} onClick={onToggle}>{body}</button>
        : <div className="bar-row">{body}</div>}
      {can && open && <TxItems items={items} catMap={ctx.catMap} isFixed={ctx.isFixed} showDate />}
    </div>
  );
}
