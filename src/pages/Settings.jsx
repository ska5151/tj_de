import { useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { currentPeriod, formatAmountInput, parseAmount, periodCfg, periodKeyOfLabel, periodLabel, periodRange, shiftPeriod, today, TYPE_LABEL, won } from '../lib/format';
import { buildImport, downloadText, dupKey, parseCsv, readFileText, templateCsv, toCsv } from '../lib/csv';
import { applyRestore, buildBackup, loadCurrent, parseBackup, planRestore } from '../lib/backup';
import { useData, useToast } from '../lib/store';
import { Empty, GripIcon, Sheet, TypeSeg, useIsDesktop, XIcon } from '../components/ui';
import { bySort, useDragSort } from '../lib/useDragSort';
import { useInstall } from '../lib/pwa';

const KINDS = ['입출금', '저축', '신용카드', '현금'];

/** 바뀐 행만 sort 갱신. 실패 시 이전 상태로 되돌림 */
async function saveOrder({ table, rows, ids, all, setAll, toast }) {
  const sorts = Object.fromEntries(ids.map((id, i) => [id, i + 1]));
  const changed = rows.filter((r) => r.sort !== sorts[r.id]);
  if (!changed.length) return;
  const prev = all;
  setAll((xs) => xs.map((x) => (x.id in sorts ? { ...x, sort: sorts[x.id] } : x)).sort(bySort));
  // select('id') 로 실제 반영된 행을 돌려받아, RLS 등으로 0건 반영된 경우도 실패로 처리
  const res = await Promise.all(changed.map((r) => supabase.from(table).update({ sort: sorts[r.id] }).eq('id', r.id).select('id')));
  const err = res.find((r) => r.error)?.error
    ?? (res.some((r) => !r.data?.length) ? { message: '순서가 DB에 저장되지 않았어요. 새로고침 후 다시 시도해 주세요' } : null);
  if (err) { setAll(prev); toast(err.message, false); return; }
  toast('순서를 바꿨어요');
}

export default function Settings() {
  return (
    <main className="page page-wide" style={{ maxWidth: 1100 }}>
      <div className="split split-2" style={{ padding: 16 }}>
        <Assets />
        <div className="split">
          <Categories />
          <Period />
          <DataPort />
          <Install />
        </div>
      </div>
    </main>
  );
}

/* ---------------- 카테고리 · 예산 ---------------- */
function Categories() {
  const { categories, setCategories, touch } = useData();
  const toast = useToast();
  const desk = useIsDesktop();
  const [type, setType] = useState('out');
  const [name, setName] = useState('');
  const list = categories.filter((c) => c.type === type);
  const sum = list.reduce((s, c) => s + Number(c.budget || 0), 0);
  const { view, dragId, itemRef, handleProps } = useDragSort(list, (ids) =>
    saveOrder({ table: 'categories', rows: list, ids, all: categories, setAll: setCategories, toast })
  );

  const saveBudget = async (c, raw) => {
    const budget = parseAmount(raw) || null;
    if ((c.budget ?? null) === budget || Number(c.budget) === budget) return;
    const { error } = await supabase.from('categories').update({ budget }).eq('id', c.id);
    if (error) { toast(error.message, false); return; }
    setCategories((cs) => cs.map((x) => (x.id === c.id ? { ...x, budget } : x)));
    toast(`${c.name} 예산 ${won(budget)}원`);
  };

  const add = async (e) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    if (list.some((c) => c.name === n)) { toast('이미 있는 카테고리예요', false); return; }
    const sort = Math.max(0, ...list.map((c) => c.sort)) + 1;
    const { data, error } = await supabase.from('categories').insert({ type, name: n, sort }).select().single();
    if (error) { toast(error.message, false); return; }
    setCategories((cs) => [...cs, data]);
    setName('');
    toast(`카테고리 '${n}' 추가`);
  };

  const rename = async (c, raw) => {
    const n = raw.trim();
    if (!n || n === c.name) return true; // 비우거나 그대로면 원래 이름 유지
    if (list.some((x) => x.id !== c.id && x.name === n)) { toast('이미 있는 카테고리예요', false); return false; }
    const { error } = await supabase.from('categories').update({ name: n }).eq('id', c.id);
    if (error) { toast(error.message, false); return false; }
    setCategories((cs) => cs.map((x) => (x.id === c.id ? { ...x, name: n } : x)));
    toast(`카테고리 '${c.name}' → '${n}'`);
    return true;
  };

  const del = async (c) => {
    if (!window.confirm(`'${c.name}' 카테고리를 삭제할까요?\n기존 내역은 '미분류'로 남아요.`)) return;
    const { error } = await supabase.from('categories').delete().eq('id', c.id);
    if (error) { toast(error.message, false); return; }
    setCategories((cs) => cs.filter((x) => x.id !== c.id));
    touch();
    toast(`카테고리 '${c.name}' 삭제`);
  };

  return (
    <section aria-labelledby="s-cat" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="sec">[categories]</p>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="s-cat" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>카테고리 · 예산</h2>
        <span className="mono" style={{ fontSize: 13, color: 'var(--fg-2)' }}>{type === 'out' ? `합계 ${won(sum)}원` : '예산 없음'}</span>
      </div>
      <TypeSeg value={type} onChange={setType} role="tablist" onPanel />
      {!desk && (
        <ul className="cat-cards">
          {view.length === 0 && <Empty as="li" cmd="config ls categories">등록된 카테고리가 없어요. 아래에서 추가해 주세요.</Empty>}
          {view.map((c) => (
            <li key={c.id} ref={itemRef(c.id)} className={'cat-card' + (dragId === c.id ? ' dragging' : '')}>
              <div className="cat-card-top">
                <button {...handleProps(c.id)} aria-label={`${c.name} 순서 변경 (드래그 또는 위·아래 화살표)`}><GripIcon /></button>
                <CategoryName c={c} onSave={rename} />
                <button className="xbtn" aria-label={`${c.name} 삭제`} onClick={() => del(c)}><XIcon /></button>
              </div>
              {type === 'out' && <BudgetInput c={c} onSave={saveBudget} card />}
            </li>
          ))}
          <li className="card" style={{ padding: 8 }}>
            <form onSubmit={add} style={{ display: 'flex', gap: 8, width: '100%' }}>
              <input className="inp" aria-label="새 카테고리 이름" placeholder="새 카테고리" style={{ flex: 1, minWidth: 0 }} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} />
              <button className="ghost green">추가</button>
            </form>
          </li>
        </ul>
      )}
      {desk && <ul className="card" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {view.length === 0 && (
          <li className="cat-row" style={{ color: 'var(--fg-3)', fontSize: 14 }}>등록된 카테고리가 없어요. 아래에서 추가해 주세요.</li>
        )}
        {view.map((c) => (
          <li key={c.id} ref={itemRef(c.id)} className={'cat-row' + (dragId === c.id ? ' dragging' : '')} style={{ paddingLeft: 4 }}>
            <button {...handleProps(c.id)} aria-label={`${c.name} 순서 변경 (드래그 또는 위·아래 화살표)`}><GripIcon /></button>
            <CategoryName c={c} onSave={rename} />
            {type === 'out' && <BudgetInput c={c} onSave={saveBudget} />}
            <button className="xbtn" aria-label={`${c.name} 삭제`} onClick={() => del(c)}><XIcon /></button>
          </li>
        ))}
        <li className="cat-row" style={{ padding: '8px 10px 8px 14px' }}>
          <form onSubmit={add} style={{ display: 'flex', gap: 8, width: '100%' }}>
            <input className="inp" aria-label="새 카테고리 이름" placeholder="새 카테고리" style={{ flex: 1, minWidth: 0 }} value={name} onChange={(e) => setName(e.target.value)} maxLength={20} />
            <button className="ghost green">추가</button>
          </form>
        </li>
      </ul>}
    </section>
  );
}

/** 카테고리 이름: 눌러서 바로 수정 (Enter·포커스 이동 = 저장, Esc = 취소) */
function CategoryName({ c, onSave }) {
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(c.name);
  const done = useRef(false); // Enter/Esc 처리 후 blur 로 한 번 더 저장되지 않게

  const start = () => { setVal(c.name); done.current = false; setEditing(true); };
  const commit = async () => {
    if (done.current) return;
    done.current = true;
    if (await onSave(c, val)) setEditing(false);
    else done.current = false; // 실패(중복 등) → 계속 수정
  };
  const cancel = () => { done.current = true; setEditing(false); };

  if (editing) {
    return (
      <input
        className="inp" aria-label={`${c.name} 이름 수정`} autoFocus maxLength={20}
        style={{ flex: 1, minWidth: 0, height: 40, fontWeight: 600 }}
        value={val}
        onChange={(e) => setVal(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); commit(); }
          else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
        }}
      />
    );
  }
  return (
    <button type="button" className="cat-name" title="눌러서 이름 수정" aria-label={`${c.name} 이름 수정`} onClick={start}>
      {c.name}
    </button>
  );
}

function BudgetInput({ c, onSave, card = false }) {
  const [val, setVal] = useState(c.budget ? won(c.budget) : '');
  return (
    <label className={card ? 'cat-card-budget' : undefined} style={card ? undefined : { display: 'flex', alignItems: 'center', gap: 6 }}>
      <span style={{ fontSize: card ? 13 : 12, color: 'var(--fg-3)', whiteSpace: 'nowrap' }}>{card ? '월 예산' : '예산'}</span>
      <input
        className="inp mono" aria-label={`${c.name} 예산`} inputMode="numeric" placeholder="0"
        style={card ? undefined : { width: 120, textAlign: 'right', height: 40 }}
        value={val}
        onChange={(e) => setVal(formatAmountInput(e.target.value))}
        onBlur={() => onSave(c, val)}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
      <span style={{ fontSize: 13, color: 'var(--fg-3)' }}>원</span>
    </label>
  );
}

/* ---------------- 자산 ---------------- */
function Assets() {
  const { assets, setAssets, balances } = useData();
  const toast = useToast();
  const desk = useIsDesktop();
  const [edit, setEdit] = useState(null);
  const { view, dragId, itemRef, handleProps } = useDragSort(assets, (ids) =>
    saveOrder({ table: 'assets', rows: assets, ids, all: assets, setAll: setAssets, toast })
  );
  return (
    <section aria-labelledby="s-asset" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="sec">[assets]</p>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 id="s-asset" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>자산</h2>
        <button className="ghost green" onClick={() => setEdit({})}>+ 자산 추가</button>
      </div>
      {assets.length === 0 && <Empty cmd="config ls assets">등록된 자산이 없어요.</Empty>}
      {view.map((a) => {
        const now = balances[a.id] ?? Number(a.base_amount);
        const numLabel = a.kind === '신용카드' ? '카드 · 결제일' : a.kind === '현금' ? '메모' : '계좌번호';
        const num = a.kind === '신용카드'
          ? [a.number, a.pay_day ? `매월 ${a.pay_day}일` : null].filter(Boolean).join(' · ')
          : a.number;
        return (
          <article key={a.id} ref={itemRef(a.id)} className={'card pad' + (dragId === a.id ? ' dragging' : '')} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <button {...handleProps(a.id)} aria-label={`${a.name} 순서 변경 (드래그 또는 위·아래 화살표)`} style={{ marginLeft: -8 }}><GripIcon /></button>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.name}</h3>
                <span className="chip">{a.kind}</span>
              </div>
              <button className="ghost" aria-label={`${a.name} 편집`} style={{ height: 36, padding: '0 12px', fontSize: 13 }} onClick={() => setEdit(a)}>편집</button>
            </div>
            {!desk && (
              <div className="asset-bal">
                <span className="k">현재 잔액</span>
                <span className="v" style={{ color: now >= 0 ? 'var(--c-ok)' : 'var(--c-fail)' }}>{(now < 0 ? '-' : '') + won(Math.abs(now))}원</span>
              </div>
            )}
            <dl className="asset-dl">
              <dt>{numLabel}</dt><dd>{num || '-'}</dd>
              {desk && <><dt>현재 잔액</dt><dd style={{ fontWeight: 700, color: now >= 0 ? 'var(--c-ok)' : 'var(--c-fail)' }}>{(now < 0 ? '-' : '') + won(Math.abs(now))}원</dd></>}
            </dl>
          </article>
        );
      })}
      {edit && <AssetSheet item={edit} onClose={() => setEdit(null)} />}
    </section>
  );
}

function AssetSheet({ item, onClose }) {
  const { reload, assets } = useData();
  const toast = useToast();
  const isNew = !item.id;
  const [name, setName] = useState(item.name ?? '');
  const [kind, setKind] = useState(item.kind ?? '입출금');
  const [number, setNumber] = useState(item.number ?? '');
  const [payDay, setPayDay] = useState(item.pay_day ?? 15);
  const [base, setBase] = useState(item.base_amount != null ? won(item.base_amount) : '');
  const [busy, setBusy] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    if (!name.trim()) { toast('자산 이름을 입력해 주세요', false); return; }
    setBusy(true);
    const row = {
      name: name.trim(), kind, number: number.trim() || null,
      pay_day: kind === '신용카드' ? Number(payDay) : null,
      base_amount: parseAmount(base),
    };
    const { error } = isNew
      ? await supabase.from('assets').insert({ ...row, sort: Math.max(0, ...assets.map((a) => a.sort ?? 0)) + 1 })
      : await supabase.from('assets').update(row).eq('id', item.id);
    setBusy(false);
    if (error) { toast(error.message, false); return; }
    await reload();
    toast(isNew ? `자산 '${row.name}' 추가` : `자산 '${row.name}' 수정`);
    onClose();
  };

  const del = async () => {
    if (!window.confirm(`'${item.name}' 자산을 삭제할까요?\n기존 내역의 자산 정보는 비워져요.`)) return;
    const { error } = await supabase.from('assets').delete().eq('id', item.id);
    if (error) { toast(error.message, false); return; }
    await reload();
    toast('자산 삭제');
    onClose();
  };

  const numLabel = kind === '신용카드' ? '카드번호 (뒷자리)' : kind === '현금' ? '메모' : '계좌번호';

  return (
    <Sheet title={isNew ? 'asset add' : 'asset edit'} onClose={onClose}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="grid2">
          <label className="field"><span className="lbl">이름</span><input className="inp" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 우리은행" autoFocus maxLength={20} /></label>
          <label className="field"><span className="lbl">종류</span>
            <select className="inp" value={kind} onChange={(e) => setKind(e.target.value)}>
              {KINDS.map((k) => <option key={k}>{k}</option>)}
            </select>
          </label>
          <label className={'field' + (kind === '신용카드' ? '' : ' span2')}><span className="lbl">{numLabel}</span>
            <input className="inp mono" value={number} onChange={(e) => setNumber(e.target.value)} placeholder={kind === '신용카드' ? '****-5521' : kind === '현금' ? '지갑' : '1002-***-***789'} maxLength={40} />
          </label>
          {kind === '신용카드' && (
            <label className="field"><span className="lbl">결제일</span>
              <select className="inp mono" value={payDay} onChange={(e) => setPayDay(e.target.value)}>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => <option key={d} value={d}>매월 {d}일</option>)}
              </select>
            </label>
          )}
          <label className="field span2"><span className="lbl">기초금액</span>
            <input className="inp mono" inputMode="numeric" style={{ textAlign: 'right' }} value={base} onChange={(e) => setBase(formatAmountInput(e.target.value))} placeholder="0" />
          </label>
        </div>
        <button className="btn-primary" style={{ height: 48 }} disabled={busy}>{isNew ? '추가하기' : '저장하기'}</button>
        {!isNew && <button type="button" className="ghost danger" onClick={del}>삭제</button>}
      </form>
    </Sheet>
  );
}

/* ---------------- 월 기준일 ---------------- */
const termBox = { background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 6, padding: '10px 12px', fontSize: 13, lineHeight: 1.8, color: 'var(--fg-2)' };
const monthDays = (label) => { const [y, m] = label.split('-').map(Number); return new Date(y, m, 0).getDate(); };

function Period() {
  const { profile, setProfile, setPeriod, pcfg } = useData();
  const toast = useToast();
  const d = profile.period_start_day;
  const overrides = pcfg.overrides;
  const key = currentPeriod(pcfg);
  const r = periodRange(key, pcfg);

  const pick = async (e) => {
    const day = parseInt(e.target.value, 10);
    const { error } = await supabase.from('profiles').update({ period_start_day: day }).eq('id', profile.id);
    if (error) { toast(error.message, false); return; }
    const next = { ...profile, period_start_day: day };
    setProfile(next);
    setPeriod(currentPeriod(periodCfg(next)));
    toast(`월 기준일 매월 ${day}일`);
  };

  /* 특정 월만 다른 시작일 — 표시 월(기간이 시작하는 달) 기준 */
  const nowLabel = periodLabel(key, pcfg);
  const months = Array.from({ length: 16 }, (_, i) => shiftPeriod(nowLabel, i - 3));
  const [ovMonth, setOvMonth] = useState(nowLabel);
  const [ovDay, setOvDay] = useState(String(overrides[nowLabel] ?? d));
  const ovMax = monthDays(ovMonth);
  const list = Object.keys(overrides).sort();

  const saveOverrides = async (next, msg) => {
    const { error } = await supabase.from('profiles').update({ period_overrides: next }).eq('id', profile.id);
    if (error) { toast(error.message, false); return; }
    setProfile({ ...profile, period_overrides: next });
    toast(msg);
  };
  const chooseMonth = (m) => {
    setOvMonth(m);
    setOvDay(String(Math.min(overrides[m] ?? d, monthDays(m))));
  };
  const addOverride = (e) => {
    e.preventDefault();
    const day = Math.min(parseInt(ovDay, 10), ovMax);
    const next = { ...overrides };
    if (day === d) {
      if (!(ovMonth in overrides)) { toast(`기본 기준일(${d}일)과 같아요`, false); return; }
      delete next[ovMonth];
      saveOverrides(next, `${ovMonth} 기본 기준일로 되돌림`);
      return;
    }
    next[ovMonth] = day;
    saveOverrides(next, `${ovMonth} 기간 ${day}일부터`);
  };
  const removeOverride = (m) => {
    const next = { ...overrides };
    delete next[m];
    saveOverrides(next, `${m} 기본 기준일로 되돌림`);
  };

  return (
    <section aria-labelledby="s-period" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="sec">[period]</p>
      <h2 id="s-period" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>월 기준일</h2>
      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ fontSize: 15, whiteSpace: 'nowrap' }}>매월</span>
          <select className="inp mono" style={{ flex: 1 }} value={d} onChange={pick}>
            {Array.from({ length: 28 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}일</option>)}
          </select>
          <span style={{ fontSize: 15, whiteSpace: 'nowrap' }}>부터 한 달</span>
        </label>
        <div className="mono" style={termBox}>
          <div><span className="c-green">$</span> period --month {nowLabel}</div>
          <div className="c-fg">{r.start} ~ {r.end}</div>
        </div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--fg-3)' }}>
          월급날에 맞추면 한 달 예산을 더 정확하게 볼 수 있어요. 가계부·고정관리·대시보드 모두 이 기준으로 묶입니다.
        </p>
      </div>

      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>특정 월만 다르게</div>
        <form onSubmit={addOverride} style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select className="inp mono" aria-label="적용할 월" style={{ flex: '1 1 120px', minWidth: 0 }} value={ovMonth} onChange={(e) => chooseMonth(e.target.value)}>
            {months.map((m) => <option key={m} value={m}>{m}{m in overrides ? ' *' : ''}</option>)}
          </select>
          <select className="inp mono" aria-label="시작일" style={{ flex: '1 1 90px', minWidth: 0 }} value={Math.min(parseInt(ovDay, 10), ovMax)} onChange={(e) => setOvDay(e.target.value)}>
            {Array.from({ length: ovMax }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}일부터</option>)}
          </select>
          <button className="ghost green">{ovMonth in overrides ? '수정' : '적용'}</button>
        </form>
        {list.length > 0 && (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {list.map((m) => {
              const rr = periodRange(periodKeyOfLabel(m, pcfg), pcfg);
              return (
                <li key={m} className="mono" style={{ ...termBox, display: 'flex', alignItems: 'center', gap: 8, padding: '4px 4px 4px 12px' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div><span className="c-green">$</span> period --month {m} --from {overrides[m]}</div>
                    <div className="c-fg">{rr.start} ~ {rr.end}</div>
                  </div>
                  <button type="button" className="xbtn" aria-label={`${m} 특정 월 설정 삭제`} onClick={() => removeOverride(m)}><XIcon /></button>
                </li>
              );
            })}
          </ul>
        )}
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--fg-3)' }}>
          월급이 당겨지거나 밀린 달만 시작일을 바꿀 수 있어요. 그 달의 시작이 바뀌면 바로 전 달은 그 전날까지로 맞춰집니다. 나머지 달은 매월 기준일을 그대로 따라요.
        </p>
      </div>
    </section>
  );
}

/* ---------------- 데이터 (CSV 내보내기 · 가져오기) ---------------- */
const PAGE = 1000;
/** 기간 내 (또는 전체) 내역을 1000행씩 나눠 받기 */
async function fetchTx(start, end) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    let q = supabase.from('transactions').select('*');
    if (start) q = q.gte('date', start);
    if (end) q = q.lte('date', end);
    const { data, error } = await q.order('date').order('created_at').order('id').range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...data);
    if (data.length < PAGE) return out;
  }
}

/** 전체 백업 · 복원 — 설정 · 카테고리 · 자산 · 고정관리 · 내역을 JSON 한 파일로 */
function Backup() {
  const { profile, setProfile, setPeriod, touch, reload } = useData();
  const toast = useToast();
  const fileRef = useRef();
  const [busy, setBusy] = useState('');
  const [plan, setPlan] = useState(null);
  const [withSettings, setWithSettings] = useState(true);

  const doExport = async () => {
    setBusy('백업 만드는 중…');
    try {
      const b = await buildBackup(profile);
      downloadText(JSON.stringify(b, null, 1), `tj-debug_백업_${today()}.json`, 'application/json');
      toast(`백업 완료 · 내역 ${won(b.transactions.length)}건 · 고정지출 ${won(b.fixed_expenses.length)}건`);
    } catch (e) {
      toast(e.message, false);
    } finally {
      setBusy('');
    }
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy('파일 확인 중…');
    try {
      const b = parseBackup(await readFileText(file));
      const p = planRestore(b, await loadCurrent());
      setPlan({ ...p, name: file.name, exportedAt: b.exported_at });
    } catch (err) {
      toast(err.message, false);
    } finally {
      setBusy('');
    }
  };

  const total = plan ? plan.newCats.length + plan.newAssets.length + plan.newFixed.length + plan.newTx.length + plan.newPayments.length : 0;
  const settingsDiffer = plan && (
    Number(plan.settings.period_start_day) !== profile.period_start_day ||
    Object.entries(plan.settings.period_overrides || {}).some(([k, v]) => (profile.period_overrides || {})[k] !== v)
  );

  const doImport = async () => {
    setBusy('가져오는 중…');
    try {
      const ws = withSettings && settingsDiffer;
      await applyRestore(plan, { profileId: profile.id, withSettings: ws, curOverrides: profile.period_overrides, onStep: (s) => setBusy(`${s} 추가 중…`) });
      if (ws) {
        const next = {
          ...profile,
          period_overrides: { ...(profile.period_overrides || {}), ...(plan.settings.period_overrides || {}) },
          ...(Number(plan.settings.period_start_day) >= 1 && Number(plan.settings.period_start_day) <= 28 ? { period_start_day: Number(plan.settings.period_start_day) } : {}),
        };
        setProfile(next);
        setPeriod(currentPeriod(periodCfg(next)));
      }
      toast('백업을 가져왔어요');
      setPlan(null);
    } catch (e) {
      toast(e.message, false);
    } finally {
      await reload();
      touch();
      setBusy('');
    }
  };

  return (
    <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>전체 백업 · 복원</div>
      <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={pickFile} />
      {!plan && (
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="ghost green" style={{ flex: 1 }} onClick={doExport} disabled={!!busy}>백업 받기</button>
          <button type="button" className="ghost" style={{ flex: 1 }} onClick={() => fileRef.current.click()} disabled={!!busy}>백업 가져오기</button>
        </div>
      )}
      {busy && <div className="mono" style={{ fontSize: 13, color: 'var(--fg-2)' }}>{busy}</div>}
      {plan && (
        <>
          <div className="mono" style={termBox}>
            <div><span className="c-green">$</span> restore {plan.name}</div>
            {plan.exportedAt && <div>백업 시각: {plan.exportedAt.slice(0, 16).replace('T', ' ')}</div>}
            <div className="c-fg">추가: 카테고리 {won(plan.newCats.length)} · 자산 {won(plan.newAssets.length)} · 고정지출 {won(plan.newFixed.length)} · 내역 {won(plan.newTx.length)} · 결제 체크 {won(plan.newPayments.length)}</div>
            <div>이미 있어서 건너뜀: 카테고리 {won(plan.skipped.categories)} · 자산 {won(plan.skipped.assets)} · 고정지출 {won(plan.skipped.fixed)} · 내역 {won(plan.skipped.transactions)}</div>
          </div>
          {settingsDiffer && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} />
              월 기준일도 백업대로 (매월 {plan.settings.period_start_day}일{Object.keys(plan.settings.period_overrides || {}).length ? ' · 특정 월 설정 포함' : ''})
            </label>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="ghost" style={{ flex: 1 }} onClick={() => setPlan(null)} disabled={!!busy}>취소</button>
            <button type="button" className="ghost green" style={{ flex: 2 }} onClick={doImport} disabled={!!busy || (total === 0 && !(withSettings && settingsDiffer))}>
              {total === 0 && !(withSettings && settingsDiffer) ? '새로 추가할 항목이 없어요' : '가져오기'}
            </button>
          </div>
        </>
      )}
      <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--fg-3)' }}>
        월 기준일 · 카테고리와 예산 · 자산 · 고정관리(결제 체크 포함) · 가계부 내역을 파일 하나로 저장해요. 가져오면 지금 데이터는 그대로 두고, 없는 항목만 더해요. 다른 계정으로 옮길 때도 쓸 수 있어요.
      </p>
    </div>
  );
}

function DataPort() {
  const { categories, assets, catMap, assetMap, period, pcfg, touch, reload } = useData();
  const toast = useToast();
  const fileRef = useRef();
  const [range, setRange] = useState('month');
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(null); // 가져오기 미리보기
  const [skipDup, setSkipDup] = useState(true);
  const label = periodLabel(period, pcfg);

  const exportCsv = async () => {
    setBusy(true);
    try {
      const r = range === 'month' ? periodRange(period, pcfg) : {};
      const [rows, fp] = await Promise.all([
        fetchTx(r.start, r.end),
        supabase.from('fixed_payments').select('transaction_id').not('transaction_id', 'is', null),
      ]);
      if (!rows.length) { toast('내보낼 내역이 없어요', false); return; }
      const fixedIds = new Set(fp.error ? [] : fp.data.map((x) => x.transaction_id));
      const csv = toCsv(rows, { catMap, assetMap, isFixed: (t) => t.is_fixed || fixedIds.has(t.id) });
      downloadText(csv, `tj-debug_${range === 'month' ? label : '전체'}_${today()}.csv`);
      toast(`${won(rows.length)}건을 CSV로 내보냈어요`);
    } catch (e) {
      toast(e.message, false);
    } finally {
      setBusy(false);
    }
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // 같은 파일을 다시 골라도 동작하게
    if (!file) return;
    setBusy(true);
    try {
      const res = buildImport(parseCsv(await readFileText(file)), { categories, assets });
      // 이미 있는 내역과 겹치는 줄 세기 — 같은 키가 기존에 n건 있으면 파일의 앞 n줄만 겹침으로 처리
      let dups = new Set();
      if (res.items.length) {
        const dates = res.items.map((x) => x.date).sort();
        const have = new Map();
        (await fetchTx(dates[0], dates[dates.length - 1])).forEach((t) => {
          const k = dupKey(t);
          have.set(k, (have.get(k) || 0) + 1);
        });
        res.items.forEach((x) => {
          const k = dupKey(x);
          if (have.get(k) > 0) { dups.add(x.line); have.set(k, have.get(k) - 1); }
        });
      }
      setPlan({ ...res, dups, name: file.name });
    } catch (err) {
      toast(err.message, false);
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    const items = plan.items.filter((x) => !(skipDup && plan.dups.has(x.line)));
    if (!items.length) { toast('등록할 내역이 없어요', false); return; }
    setBusy(true);
    let done = 0;
    try {
      // 1) 없는 카테고리 · 자산 만들기 (목록 맨 뒤에 추가)
      const cats = [...categories];
      for (const c of plan.newCats) {
        if (!items.some((x) => x.type === c.type && x.category === c.name)) continue;
        const sort = Math.max(0, ...cats.filter((x) => x.type === c.type).map((x) => x.sort)) + 1;
        const { data, error } = await supabase.from('categories').insert({ type: c.type, name: c.name, sort }).select().single();
        if (error) throw error;
        cats.push(data);
      }
      const used = new Set(items.flatMap((x) => [x.asset, x.to]).filter(Boolean));
      const newAssets = plan.newAssets.filter((n) => used.has(n));
      const accs = [...assets];
      if (newAssets.length) {
        const base = Math.max(0, ...accs.map((a) => a.sort));
        const { data, error } = await supabase.from('assets')
          .insert(newAssets.map((name, i) => ({ name, kind: '입출금', sort: base + i + 1 }))).select();
        if (error) throw error;
        accs.push(...data);
      }
      const catId = (type, name) => (name ? cats.find((c) => c.type === type && c.name === name)?.id ?? null : null);
      const assetId = (name) => (name ? accs.find((a) => a.name === name)?.id ?? null : null);

      // 2) 내역 등록 (500건씩)
      const rows = items.map((x) => ({
        type: x.type, amount: x.amount, date: x.date,
        category_id: catId(x.type, x.category),
        asset_id: assetId(x.asset),
        to_asset_id: x.type === 'move' ? assetId(x.to) : null,
        memo: x.memo, tags: x.tags, is_fixed: x.is_fixed,
      }));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from('transactions').insert(rows.slice(i, i + 500));
        if (error) throw error;
        done += Math.min(500, rows.length - i);
      }
      toast(`${won(done)}건을 가져왔어요`);
      setPlan(null);
    } catch (e) {
      toast(done ? `${won(done)}건까지 등록하고 멈췄어요: ${e.message}` : e.message, false);
    } finally {
      await reload();
      touch();
      setBusy(false);
    }
  };

  const count = plan ? plan.items.length - (skipDup ? plan.dups.size : 0) : 0;
  const byType = plan ? ['out', 'in', 'move'].map((t) => [t, plan.items.filter((x) => x.type === t && !(skipDup && plan.dups.has(x.line))).length]) : [];

  return (
    <section aria-labelledby="s-data" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="sec">[data]</p>
      <h2 id="s-data" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>데이터 내보내기 · 가져오기</h2>
      <Backup />
      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>CSV 내보내기</div>
        <div style={{ display: 'flex', gap: 8 }}>
          <select className="inp mono" aria-label="내보낼 기간" style={{ flex: 1, minWidth: 0 }} value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="month">{label} (보고 있는 달)</option>
            <option value="all">전체 기간</option>
          </select>
          <button type="button" className="ghost green" onClick={exportCsv} disabled={busy}>내보내기</button>
        </div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--fg-3)' }}>
          엑셀에서 바로 열 수 있어요. 백업해 두거나, 엑셀에서 고친 뒤 아래에서 다시 가져올 수 있어요.
        </p>
      </div>

      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 15, fontWeight: 700 }}>CSV 가져오기</span>
          <button type="button" className="ghost" style={{ height: 36, fontSize: 13 }} onClick={() => downloadText(templateCsv(), 'tj-debug_양식.csv')}>양식 받기</button>
        </div>
        <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={pickFile} />
        {!plan && (
          <button type="button" className="ghost green" onClick={() => fileRef.current.click()} disabled={busy}>{busy ? '읽는 중…' : 'CSV 파일 고르기'}</button>
        )}
        {plan && (
          <>
            <div className="mono" style={termBox}>
              <div><span className="c-green">$</span> import {plan.name}</div>
              <div className="c-fg">
                {won(count)}건 등록 예정
                {count > 0 && ` (${byType.filter(([, n]) => n).map(([t, n]) => `${TYPE_LABEL[t]} ${won(n)}`).join(' · ')})`}
              </div>
              {plan.newCats.length > 0 && <div>새 카테고리: {plan.newCats.map((c) => `${c.name}(${TYPE_LABEL[c.type]})`).join(', ')}</div>}
              {plan.newAssets.length > 0 && <div>새 자산: {plan.newAssets.join(', ')}</div>}
              {plan.errors.length > 0 && (
                <div className="c-fail">
                  {won(plan.errors.length)}줄은 건너뜀
                  {plan.errors.slice(0, 5).map((x) => <div key={x.line}>· {x.line}번째 줄: {x.msg}</div>)}
                  {plan.errors.length > 5 && <div>· …외 {won(plan.errors.length - 5)}줄</div>}
                </div>
              )}
            </div>
            {plan.dups.size > 0 && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={skipDup} onChange={(e) => setSkipDup(e.target.checked)} />
                이미 있는 내역과 같은 {won(plan.dups.size)}건은 건너뛰기
              </label>
            )}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="ghost" style={{ flex: 1 }} onClick={() => setPlan(null)} disabled={busy}>취소</button>
              <button type="button" className="ghost green" style={{ flex: 2 }} onClick={runImport} disabled={busy || count === 0}>
                {busy ? '등록 중…' : `${won(count)}건 가져오기`}
              </button>
            </div>
          </>
        )}
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--fg-3)' }}>
          첫 줄에 날짜 · 구분 · 금액 칸이 있어야 하고, 카테고리 · 자산 · 받는 자산 · 메모 · 태그 · 고정은 있으면 함께 등록해요. 없는 카테고리와 자산은 새로 만들어요 (자산 종류는 입출금, 설정에서 바꿀 수 있어요).
        </p>
      </div>
    </section>
  );
}

/* ---------------- 앱 설치 (PWA) ---------------- */
// 상태별 안내 — 버튼은 브라우저가 설치 가능하다고 알려줄 때(available)만 보임
const INSTALL_MSG = {
  installed: ['[ ok ]', 'c-ok', '앱으로 설치되어 있어요. 홈 화면 아이콘으로 열면 주소창 없이 전체 화면으로 쓸 수 있어요.'],
  available: ['[ -- ]', 'c-blue', '홈 화면이나 바탕화면에 설치하면 앱처럼 바로 열 수 있어요.'],
  ios: ['[ -- ]', 'c-blue', 'Safari 아래쪽 공유 버튼(□↑)을 누르고 ‘홈 화면에 추가’를 고르세요.'],
  insecure: ['[fail]', 'c-fail', 'HTTPS 주소에서만 설치할 수 있어요. 배포된 주소로 접속해 주세요.'],
  waiting: ['[warn]', 'c-warn', '이 브라우저에서는 설치 버튼을 띄울 수 없어요. Chrome · Edge · 삼성 인터넷에서 열거나, 브라우저 메뉴의 ‘앱 설치’ · ‘홈 화면에 추가’를 이용해 주세요.'],
};

function Install() {
  const { state, install } = useInstall();
  const toast = useToast();
  const [tag, tone, msg] = INSTALL_MSG[state];

  const onInstall = async () => {
    const r = await install();
    if (r === 'accepted') toast('앱을 설치했어요');
    else if (r === 'dismissed') toast('설치를 취소했어요', false);
  };

  return (
    <section aria-labelledby="s-install" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <p className="sec">[install]</p>
      <h2 id="s-install" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>앱 설치</h2>
      <div className="card pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="mono" style={{ background: 'var(--bg)', border: '1px solid var(--line)', borderRadius: 6, padding: '10px 12px', fontSize: 13, lineHeight: 1.8, color: 'var(--fg-2)' }}>
          <div><span className="c-green">$</span> pwa status</div>
          <div><span className={tone}>{tag}</span> {state}</div>
        </div>
        <p style={{ margin: 0, fontSize: 13, lineHeight: 1.6, color: 'var(--fg-3)' }}>{msg}</p>
        {state === 'available' && (
          <button type="button" className="btn-primary" style={{ height: 48 }} onClick={onInstall}>앱 설치하기</button>
        )}
      </div>
    </section>
  );
}
