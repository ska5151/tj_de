import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useData, useToast } from '../lib/store';
import { daysBetween, dueDateInPeriod, formatAmountInput, parseAmount, parseYmd, periodLabel, periodRange, shiftPeriod, today, won, ymd } from '../lib/format';
import { Empty, MonthNav, PencilIcon, Sheet, useIsDesktop } from '../components/ui';

/** 해당 달에 적용되는 고정지출인지 ('YYYY-MM'은 문자열 비교로 순서 비교 가능) */
const activeIn = (it, period) =>
  (!it.start_period || it.start_period <= period) && (!it.end_period || period <= it.end_period);
const isOneOff = (it) => !!it.start_period && it.start_period === it.end_period;

const FIELDS = ['name', 'day', 'amount', 'category_id', 'asset_id', 'memo'];
const unchanged = (it, row) => FIELDS.every((k) => String(it[k] ?? '') === String(row[k] ?? ''));

const T = () => supabase.from('fixed_expenses');
const P = () => supabase.from('fixed_payments');
const pick = (it) => Object.fromEntries(FIELDS.map((k) => [k, it[k] ?? null]));
/** 기간별로 나뉜 같은 고정지출 묶음 키 (원본 행은 series_id 가 비어 있고 자기 id 가 키) */
const seriesKey = (it) => it.series_id ?? it.id;
/** 같은 묶음에서 period 다음 달 이후에 시작하는 행들 */
const futureOf = (siblings, period) => siblings.filter((x) => x.start_period && x.start_period > period);

/** 단계별 실행. 하나라도 실패하면 앞 단계를 역순으로 되돌리고 error 반환 */
async function runSteps(steps) {
  const undo = [];
  for (const s of steps) {
    const { error } = await s.run();
    if (error) {
      for (const u of undo.reverse()) await u();
      return error;
    }
    undo.push(s.undo);
  }
  return null;
}

/** 단계 빌더: 행 추가 · 결제 체크 이동 · 행 수정 · 행 삭제 (각각 되돌리기 포함) */
function stepper(ids) {
  const steps = [];
  const id = (k) => ids[k] ?? k; // 키가 ids 에 없으면 실제 id 로 취급
  return {
    steps,
    insert: (key, values) => steps.push({
      run: async () => {
        const r = await T().insert(values).select('id').single();
        if (r.data) ids[key] = r.data.id;
        return r;
      },
      undo: () => T().delete().eq('id', ids[key]),
    }),
    movePay: (from, to, range = (q) => q) => steps.push({
      run: () => range(P().update({ fixed_id: id(to) }).eq('fixed_id', id(from))),
      undo: () => range(P().update({ fixed_id: id(from) }).eq('fixed_id', id(to))),
    }),
    update: (row, values) => steps.push({
      run: () => T().update(values).eq('id', row.id),
      undo: () => T().update(Object.fromEntries(Object.keys(values).map((k) => [k, row[k] ?? null]))).eq('id', row.id),
    }),
    remove: (row) => steps.push({
      run: () => T().delete().eq('id', row.id),
      undo: () => T().insert(row), // 같은 id 로 복원
    }),
  };
}

/**
 * period 한 달에만 적용 → [~전달: 기존] [period: 수정] (다음 달부터는 없음)
 * 같은 묶음의 이후 달 행과 다음 달 이후 결제 체크는 삭제
 */
async function onlyThisMonth(item, row, period, siblings) {
  const hasPast = !item.start_period || item.start_period < period;
  const ids = {};
  const st = stepper(ids);
  if (hasPast) {
    st.insert('cur', { ...row, start_period: period, end_period: period, series_id: seriesKey(item) });
    st.movePay(item.id, 'cur', (q) => q.eq('period', period));
    st.update(item, { end_period: shiftPeriod(period, -1) });
  } else {
    st.update(item, { ...row, end_period: period });
  }
  for (const f of futureOf(siblings, period)) st.remove(f);
  const error = await runSteps(st.steps);
  if (!error) await P().delete().eq('fixed_id', item.id).gt('period', period);
  return error;
}

/**
 * period 부터 이후 달 모두 수정 내용 적용 → [~전달: 기존] [period~: 수정]
 * 같은 묶음의 이후 달 행(이번 달만 수정한 달 포함)은 합쳐서 하나로 만듦
 */
async function editFromMonth(item, row, period, siblings) {
  const series = seriesKey(item);
  const hasPast = !item.start_period || item.start_period < period;
  const future = futureOf(siblings, period);
  // 끝나는 달: 이후 행이 있으면 그 끝, 없으면 기존 끝 (한 달짜리였다면 해제 → 계속 반복)
  const end = future.length
    ? (future.some((f) => !f.end_period) ? null : future.map((f) => f.end_period).sort().at(-1))
    : isOneOff(item) ? null : item.end_period ?? null;
  const ids = {};
  const st = stepper(ids);
  if (hasPast) {
    st.insert('cur', { ...row, start_period: period, end_period: end, series_id: series });
    st.movePay(item.id, 'cur', (q) => q.gte('period', period));
  } else {
    ids.cur = item.id;
  }
  for (const f of future) {
    st.movePay(f.id, 'cur');
    st.remove(f);
  }
  st.update(item, hasPast ? { end_period: shiftPeriod(period, -1) } : { ...row, end_period: end });
  return runSteps(st.steps);
}

/** period 부터 삭제: 지난 달은 유지, 같은 묶음의 이후 달 행도 함께 삭제 */
async function deleteFromMonth(item, period, siblings) {
  const hasPast = !item.start_period || item.start_period < period;
  const st = stepper({});
  for (const f of futureOf(siblings, period)) st.remove(f);
  if (hasPast) {
    st.update(item, { end_period: shiftPeriod(period, -1) });
  } else {
    st.remove(item);
  }
  const error = await runSteps(st.steps);
  // 종료 이후 달의 결제 체크 정리 (완전 삭제 시엔 cascade 로 함께 삭제됨)
  if (!error && hasPast) await P().delete().eq('fixed_id', item.id).gte('period', period);
  return error;
}

/** 가계부에 등록할 날짜: 결제일이 있으면 그 달의 결제일, 유동이면 오늘(기간 밖이면 기간 안으로 맞춤) */
function payDate(it, period, startDay) {
  if (it.day != null) return ymd(dueDateInPeriod(period, startDay, it.day));
  const r = periodRange(period, startDay);
  const t = today();
  return t < r.start ? r.start : t > r.end ? r.end : t;
}

export default function Fixed() {
  const { period, startDay, catMap, assets, assetMap, rev, touch } = useData();
  const toast = useToast();
  const [items, setItems] = useState(null);
  const [paid, setPaid] = useState(new Map()); // fixed_id → 가계부 transaction_id (없으면 null)
  const [pending, setPending] = useState(new Set()); // 처리 중인 항목 (연타 방지)
  const [edit, setEdit] = useState(null); // null | {} | item
  const [ask, setAsk] = useState(null); // 체크 시 '지출로 등록할까요?' 물어보는 항목
  const [fAsset, setFAsset] = useState('all'); // 자산 필터: 'all' | asset id | 'none'(자산 없음)
  const desk = useIsDesktop();

  const load = useCallback(async () => {
    const [f, p] = await Promise.all([
      supabase.from('fixed_expenses').select('*').order('day').order('created_at'),
      supabase.from('fixed_payments').select('fixed_id, transaction_id').eq('period', period),
    ]);
    if (f.error || p.error) { toast((f.error || p.error).message, false); return; }
    setItems(f.data);
    setPaid(new Map(p.data.map((r) => [r.fixed_id, r.transaction_id])));
  }, [period, toast, rev]); // rev: 가계부에서 내역 삭제 시(체크도 함께 해제됨) 다시 불러오기

  useEffect(() => { load(); }, [load]);

  /** 체크박스 클릭: 체크할 땐 가계부 지출 등록 여부를 먼저 물어봄, 해제는 바로 처리 */
  const onCheck = (it) => {
    if (pending.has(it.id)) return;
    if (paid.has(it.id)) toggle(it);
    else setAsk(it);
  };

  /**
   * 체크(register): 가계부에 지출 내역 추가 → 결제 체크 저장 (자산 잔액은 가계부 내역 기준이라 함께 반영)
   * 체크(!register): 가계부 등록 없이 결제 체크만 저장 (transaction_id 비움)
   * 해제: 연결된 가계부 내역이 있으면 삭제 (체크는 cascade 로 함께 삭제) → 남은 체크 삭제
   */
  const toggle = async (it, register = true) => {
    if (pending.has(it.id)) return;
    const was = paid.has(it.id);
    const txId = paid.get(it.id);
    setPending((s) => new Set(s).add(it.id));
    setPaid((m) => { const n = new Map(m); was ? n.delete(it.id) : n.set(it.id, null); return n; }); // optimistic

    let error;
    if (was) {
      if (txId) ({ error } = await supabase.from('transactions').delete().eq('id', txId));
      if (!error) ({ error } = await P().delete().eq('fixed_id', it.id).eq('period', period));
    } else if (!register) {
      ({ error } = await P().insert({ fixed_id: it.id, period, transaction_id: null }));
    } else {
      const tx = await supabase.from('transactions').insert({
        type: 'out', amount: it.amount, date: payDate(it, period, startDay),
        category_id: it.category_id ?? null, asset_id: it.asset_id ?? null,
        memo: it.name,
      }).select('id').single();
      error = tx.error;
      if (!error) {
        ({ error } = await P().insert({ fixed_id: it.id, period, transaction_id: tx.data.id }));
        if (error) await supabase.from('transactions').delete().eq('id', tx.data.id); // 되돌리기
        else setPaid((m) => new Map(m).set(it.id, tx.data.id));
      }
    }
    setPending((s) => { const n = new Set(s); n.delete(it.id); return n; });
    if (error) { toast(error.message, false); load(); return; }
    if (was) toast(txId ? `'${it.name}' 체크 해제 · 가계부 내역 삭제` : `'${it.name}' 체크 해제`);
    else toast(register ? `'${it.name}' ${won(it.amount)}원 가계부에 등록` : `'${it.name}' 결제 체크 (가계부 미등록)`);
    if (was ? txId : register) touch(); // 가계부·자산 잔액 갱신
  };

  /** 항목의 자산 필터 키 (자산이 없거나 삭제된 자산이면 'none') */
  const assetKey = useCallback((it) => (assetMap[it.asset_id] ? it.asset_id : 'none'), [assetMap]);

  /** 이 달 고정지출에 쓰인 자산만 필터 목록으로 (설정의 자산 순서대로, 자산 없음은 맨 뒤) */
  const filters = useMemo(() => {
    if (!items) return [];
    const cnt = new Map();
    items.filter((it) => activeIn(it, period)).forEach((it) => {
      const k = assetKey(it);
      cnt.set(k, (cnt.get(k) || 0) + 1);
    });
    return [
      ...assets.filter((a) => cnt.has(a.id)).map((a) => ({ id: a.id, name: a.name, n: cnt.get(a.id) })),
      ...(cnt.has('none') ? [{ id: 'none', name: '자산 없음', n: cnt.get('none') }] : []),
    ];
  }, [items, period, assets, assetKey]);
  // 다른 달로 이동해서 선택한 자산이 없으면 전체로 보여줌
  const fa = filters.some((f) => f.id === fAsset) ? fAsset : 'all';

  const view = useMemo(() => {
    if (!items) return null;
    const now = parseYmd(today());
    let paidSum = 0, allSum = 0, done = 0;
    const rows = items.filter((it) => activeIn(it, period) && (fa === 'all' || assetKey(it) === fa)).map((it) => {
      const isPaid = paid.has(it.id);
      allSum += Number(it.amount);
      if (isPaid) { paidSum += Number(it.amount); done++; }
      if (isPaid) return { ...it, isPaid, status: '✓ 결제완료' };
      if (it.day == null) return { ...it, isPaid, status: '결제 대기' }; // 유동: D-day 없음
      const left = daysBetween(now, dueDateInPeriod(period, startDay, it.day));
      return {
        ...it, isPaid,
        status: left > 0 ? `결제 예정 D-${left}` : left === 0 ? '결제 예정 D-DAY' : '미결제',
      };
    });
    return { rows, paidSum, allSum, done, pct: allSum ? Math.round((paidSum / allSum) * 100) : 0 };
  }, [items, paid, period, startDay, fa, assetKey]);

  return (
    <main className="page">
      <section style={{ padding: '16px 16px 0', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <MonthNav />

        {filters.length > 1 && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="lbl" style={{ flex: 'none' }}>자산</span>
            <select className="inp" style={{ height: 40 }} value={fa} onChange={(e) => setFAsset(e.target.value)}>
              <option value="all">전체 ({filters.reduce((n, f) => n + f.n, 0)}건)</option>
              {filters.map((f) => <option key={f.id} value={f.id}>{f.name} ({f.n}건)</option>)}
            </select>
          </label>
        )}

        <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span style={{ fontSize: 14, color: 'var(--fg-2)' }}>결제 완료{fa !== 'all' && <span className="c-green"> · {filters.find((f) => f.id === fa)?.name}</span>}</span>
            <span className="mono" style={{ fontSize: 14, color: 'var(--fg-2)' }}>{view?.done ?? 0} / {view?.rows.length ?? 0}건</span>
          </div>
          <div className="mono" style={{ fontSize: 24, fontWeight: 700 }}>
            {won(view?.paidSum)}<span style={{ fontSize: 15, color: 'var(--fg-3)', fontWeight: 500 }}> / {won(view?.allSum)}원</span>
          </div>
          <div className="bar" aria-hidden="true"><div style={{ width: (view?.pct ?? 0) + '%' }} /></div>
          <div style={{ fontSize: 13, color: 'var(--fg-3)' }}>
            {fa === 'all' ? '남은 고정지출' : '이 자산의 남은 고정지출'} <span className="mono c-fixed" style={{ fontWeight: 700 }}>{won((view?.allSum ?? 0) - (view?.paidSum ?? 0))}원</span>
          </div>
        </div>

        <p className="mono" style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--fg-3)' }}>
          <span className="c-green">#</span> 체크할 때 가계부에 지출로 등록할지 선택 · 해제하면 등록한 내역도 삭제돼요
        </p>
      </section>

      {!desk && (
        <ul aria-label="고정지출 목록" className="fx-cards">
          {view === null && <li className="card empty">loading…</li>}
          {view && view.rows.length === 0 && <Empty as="li" cmd="fixed ls">등록된 고정지출이 없어요. 월세 · 구독 · 보험 등을 추가해 보세요.</Empty>}
          {view?.rows.map((it) => (
            <FixedCard key={it.id} it={it} busy={pending.has(it.id)} onToggle={() => onCheck(it)} onEdit={() => setEdit(it)}
              asset={assetMap[it.asset_id]?.name} cat={catMap[it.category_id]?.name} />
          ))}
        </ul>
      )}

      {desk && <ul aria-label="고정지출 목록" className="card fx-list">
        {view === null && <li className="empty">loading…</li>}
        {view && view.rows.length === 0 && <Empty as="li" card={false} cmd="fixed ls">등록된 고정지출이 없어요. 월세 · 구독 · 보험 등을 추가해 보세요.</Empty>}
        {view?.rows.map((it) => (
          <li key={it.id} style={{ display: 'flex', alignItems: 'center' }}>
            <div className="fx-row" style={{ flex: 1, minWidth: 0, paddingRight: 4 }}>
              <input type="checkbox" aria-label={`${it.name} 결제 체크`} checked={it.isPaid} disabled={pending.has(it.id)} onChange={() => onCheck(it)} />
              <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, color: it.isPaid ? 'var(--fg-2)' : 'var(--fg)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
                  {isOneOff(it) && <span className="chip" style={{ color: 'var(--c-fixed)', borderColor: 'var(--c-fixed)' }}>이번 달만</span>}
                </div>
                <div style={{ fontSize: 13, color: 'var(--fg-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {it.day == null ? '매월 유동' : `매월 ${it.day}일`} · {assetMap[it.asset_id]?.name ?? '-'} · {catMap[it.category_id]?.name ?? '-'}
                </div>
                {it.memo && (
                  <div style={{ display: 'flex', gap: 6, fontSize: 13, lineHeight: 1.5, color: 'var(--fg-2)' }}>
                    <span className="mono c-green" style={{ flex: 'none' }}>//</span>
                    <span
                      title={it.memo}
                      style={{ minWidth: 0, whiteSpace: 'pre-line', overflowWrap: 'anywhere', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}
                    >{it.memo}</span>
                  </div>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 3 }}>
                <span className="mono" style={{ fontSize: 15, fontWeight: 700, whiteSpace: 'nowrap' }}>{won(it.amount)}원</span>
                <span className="mono" style={{ fontSize: 12, whiteSpace: 'nowrap', color: it.isPaid ? 'var(--c-ok)' : it.status === '미결제' ? 'var(--c-fail)' : 'var(--c-warn)' }}>{it.status}</span>
              </div>
            </div>
            <button className="xbtn" aria-label={`${it.name} 편집`} onClick={() => setEdit(it)} style={{ marginRight: 6 }}><PencilIcon /></button>
          </li>
        ))}
      </ul>}

      <div style={{ padding: '14px 16px 0' }}>
        <button className="dashed" onClick={() => setEdit({})}>+ 고정지출 추가</button>
      </div>

      {ask && (
        <RegisterAsk
          it={ask}
          onAnswer={(register) => { const it = ask; setAsk(null); toggle(it, register); }}
          onCancel={() => setAsk(null)}
        />
      )}

      {edit && <FixedSheet item={edit} all={items ?? []} period={period} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </main>
  );
}

/** 체크 시 확인창: 예 → 가계부 지출 등록 + 체크, 아니요 → 체크만 (바깥 클릭·Esc 는 취소) */
function RegisterAsk({ it, onAnswer, onCancel }) {
  const yesRef = useRef(null);
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  useEffect(() => {
    yesRef.current?.focus();
    const k = (e) => e.key === 'Escape' && cancelRef.current();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  return (
    <div className="backdrop center" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="reg-ask-title" aria-describedby="reg-ask-desc">
        <p id="reg-ask-title" className="dialog-title">지출로 등록 하겠습니까?</p>
        <p id="reg-ask-desc" className="dialog-desc">
          {it.name} · <span className="mono">{won(it.amount)}원</span><br />
          아니요를 눌러도 결제 체크는 돼요
        </p>
        <div className="dialog-btns">
          <button type="button" className="btn-outline" onClick={() => onAnswer(false)}>아니요</button>
          <button type="button" className="btn-primary" ref={yesRef} onClick={() => onAnswer(true)}>예</button>
        </div>
      </div>
    </div>
  );
}

/** 모바일 고정지출 카드 (체크박스를 직접 눌러야 결제 체크) */
function FixedCard({ it, busy, onToggle, onEdit, asset, cat }) {
  const tone = it.isPaid ? 'var(--c-ok)' : it.status === '미결제' ? 'var(--c-fail)' : 'var(--c-warn)';
  return (
    <li className={'fx-card' + (it.isPaid ? ' paid' : '')}>
      <label className="fx-chk">
        <input type="checkbox" aria-label={`${it.name} 결제 체크`} checked={it.isPaid} disabled={busy} onChange={onToggle} />
      </label>
      <div className="fx-body">
        <div className="fx-head">
          <span className="fx-name">{it.name}</span>
          {isOneOff(it) && <span className="chip" style={{ color: 'var(--c-fixed)', borderColor: 'var(--c-fixed)' }}>이번 달만</span>}
          <button className="xbtn" aria-label={`${it.name} 편집`} onClick={onEdit}><PencilIcon /></button>
        </div>
        <div className="fx-amt">
          <span className="fx-a">{won(it.amount)}원</span>
          <span className="fx-status" style={{ color: tone }}>{it.status}</span>
        </div>
        <div className="fx-meta">
          <span className="chip">{it.day == null ? '매월 유동' : `매월 ${it.day}일`}</span>
          {asset && <span className="chip">{asset}</span>}
          {cat && <span className="chip">{cat}</span>}
        </div>
        {it.memo && <p className="fx-memo" title={it.memo}>{it.memo}</p>}
      </div>
    </li>
  );
}

function FixedSheet({ item, all, period, onClose, onSaved }) {
  const { categories, assets, startDay } = useData();
  const label = periodLabel(period, startDay); // 화면 표시용 월
  const toast = useToast();
  const isNew = !item.id;
  const outCats = categories.filter((c) => c.type === 'out');
  const [name, setName] = useState(item.name ?? '');
  // 'flex' = 유동 (결제일 일정하지 않음 → DB에는 null)
  const [day, setDay] = useState(isNew ? 1 : item.day ?? 'flex');
  const [memo, setMemo] = useState(item.memo ?? '');
  // 같은 고정지출이 기간별로 나뉜 다른 행들
  const siblings = isNew ? [] : all.filter((x) => x.id !== item.id && seriesKey(x) === seriesKey(item));
  const single = !isNew && isOneOff(item);
  // 체크 = 해당 월에만 적용 (추가·수정 동일)
  const [oneOff, setOneOff] = useState(single);
  const [amt, setAmt] = useState(item.amount ? won(item.amount) : '');
  const [cat, setCat] = useState(item.category_id ?? outCats[0]?.id ?? '');
  const [asset, setAsset] = useState(item.asset_id ?? assets[0]?.id ?? '');
  const [busy, setBusy] = useState(false);
  // 지난 달에도 적용되던 항목인지 → 수정·삭제는 이번 달부터만 반영하고 지난 달은 그대로 둠
  const hasPast = !isNew && (!item.start_period || item.start_period < period);
  const pastKept = hasPast || siblings.some((x) => !x.start_period || x.start_period < period);

  const save = async (e) => {
    e.preventDefault();
    const amount = parseAmount(amt);
    if (!name.trim() || !amount) { toast('이름과 금액을 입력해 주세요', false); return; }
    setBusy(true);
    const row = {
      name: name.trim(), day: day === 'flex' ? null : Number(day), amount,
      category_id: cat || null, asset_id: asset || null, memo: memo.trim() || null,
    };

    let error, msg = `고정지출 '${row.name}' 수정`;
    if (isNew) {
      // 추가한 달부터 적용 (지난 달에는 나타나지 않음)
      ({ error } = await T().insert({ ...row, start_period: period, end_period: oneOff ? period : null }));
      msg = `고정지출 '${row.name}' 추가`;
    } else if (oneOff) {
      // 해당 월에만 적용: 지난 달은 유지, 다음 달부터 없음
      const nothing = single && unchanged(item, row) && futureOf(siblings, period).length === 0;
      if (!nothing) error = await onlyThisMonth(item, row, period, siblings);
      msg = `고정지출 '${row.name}' ${label}에만 적용`;
    } else if (single || futureOf(siblings, period).length || !unchanged(item, row)) {
      // 이번 달부터 이후 달 모두 적용 (한 달만 적용 해제 포함)
      error = await editFromMonth(item, row, period, siblings);
      msg = hasPast ? `고정지출 '${row.name}' ${label}부터 수정` : `고정지출 '${row.name}' 수정`;
    }
    setBusy(false);
    if (error) { toast(error.message, false); return; }
    toast(msg);
    onSaved();
  };

  const del = async () => {
    // 지난 달에도 적용되던 항목 → 전달까지로 종료해서 지난 달 기록은 유지
    // 이번 달에 시작한 항목 → 남길 달이 없으므로 완전히 삭제
    // 같은 묶음의 이후 달 행(이번 달만 수정으로 나뉜 행 포함)도 함께 삭제
    const msg = pastKept
      ? `'${item.name}' 고정지출을 ${label}부터 삭제할까요?\n지난 달 고정관리에는 그대로 남아요.`
      : `'${item.name}' 고정지출을 삭제할까요?`;
    if (!window.confirm(msg)) return;
    const error = await deleteFromMonth(item, period, siblings);
    if (error) { toast(error.message, false); return; }
    toast(pastKept ? `고정지출 ${label}부터 삭제` : '고정지출 삭제');
    onSaved();
  };

  return (
    <Sheet title={isNew ? 'fixed add' : 'fixed edit'} onClose={onClose}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label className="field"><span className="lbl">이름</span><input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 월세, 넷플릭스" autoFocus /></label>
        <div className="grid2">
          <label className="field"><span className="lbl">매월 결제일</span>
            <select className="inp mono" value={day} onChange={(e) => setDay(e.target.value)}>
              <option value="flex">유동</option>
              {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}일</option>)}
            </select>
          </label>
          <label className="field"><span className="lbl">금액</span>
            <input className="inp mono" inputMode="numeric" style={{ textAlign: 'right' }} value={amt} onChange={(e) => setAmt(formatAmountInput(e.target.value))} placeholder="0" />
          </label>
          <label className="field"><span className="lbl">카테고리</span>
            <select className="inp" value={cat} onChange={(e) => setCat(e.target.value)}>
              {outCats.length === 0 && <option value="">없음</option>}
              {outCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field"><span className="lbl">자산</span>
            <select className="inp" value={asset} onChange={(e) => setAsset(e.target.value)}>
              {assets.length === 0 && <option value="">없음</option>}
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>
        <label className="card" style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px', cursor: 'pointer', background: 'var(--bg)' }}>
          <input type="checkbox" checked={oneOff} onChange={(e) => setOneOff(e.target.checked)} style={{ width: 20, height: 20, margin: 0, flex: 'none', accentColor: 'var(--green)' }} />
          <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 600 }}>
              <span className="mono">{label}</span> 한 달만 적용
            </span>
            <span style={{ fontSize: 12, color: 'var(--fg-3)' }}>
              {oneOff
                ? (pastKept ? '다음 달부터는 나타나지 않아요 · 지난 달은 그대로 유지' : '다른 달 고정관리에는 나타나지 않아요')
                : `끄면 ${label}부터 매월 반복돼요`}
            </span>
          </span>
        </label>
        <label className="field"><span className="lbl">메모</span>
          <textarea
            className="inp" rows={3} value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300}
            placeholder={'예: 사용량에 따라 금액 변동\n해지 예정'}
            style={{ height: 'auto', minHeight: 76, padding: '10px 12px', lineHeight: 1.5, resize: 'vertical' }}
          />
        </label>
        {pastKept && (
          <p className="mono" style={{ margin: 0, fontSize: 12, color: 'var(--fg-3)' }}>
            <span className="c-green">#</span> 지난 달 고정관리는 수정·삭제해도 그대로 유지돼요
          </p>
        )}
        <button className="btn-primary" style={{ height: 48 }} disabled={busy}>{isNew ? '추가하기' : '저장하기'}</button>
        {!isNew && <button type="button" className="ghost danger" onClick={del}>삭제</button>}
      </form>
    </Sheet>
  );
}
