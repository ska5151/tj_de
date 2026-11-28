import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useData, useToast } from '../lib/store';
import { formatAmountInput, mergeTags, parseAmount, today, TYPE_LABEL } from '../lib/format';
import { TypeSeg } from './ui';
import TagInput from './TagInput';

/**
 * 새 내역 등록 폼
 * - desktop: 데스크톱 가계부 왼쪽 패널
 * - sheet: 모바일 빠른 등록 시트 안 (카드 테두리·제목 없이, 등록하면 onDone)
 */
export default function EntryForm({ desktop = false, sheet = false, onDone }) {
  const { categories, assets, touch } = useData();
  const toast = useToast();
  const [type, setType] = useState('out');
  const [amt, setAmt] = useState('');
  const [date, setDate] = useState(today());
  const [cat, setCat] = useState('');
  // 자산: null = 아직 안 고름 (자산 목록이 오면 기본값으로), '' = 없음 (이체에서만 선택 가능)
  const [asset, setAsset] = useState(null);
  const [toAsset, setToAsset] = useState(null);
  const [memo, setMemo] = useState('');
  const [tags, setTags] = useState([]);
  const [tagDraft, setTagDraft] = useState('');
  const [fixed, setFixed] = useState(false); // 고정지출로 등록 (지출만)
  const [busy, setBusy] = useState(false);
  const amtRef = useRef();
  const p = desktop ? 'd-' : sheet ? 's-' : ''; // 한 화면에 폼이 두 개 있을 수 있어 id 를 구분

  const cats = useMemo(() => categories.filter((c) => c.type === type), [categories, type]);

  useEffect(() => {
    if (!cats.find((c) => c.id === cat)) setCat(cats[0]?.id ?? '');
  }, [cats, cat]);
  useEffect(() => {
    const ok = (id) => assets.some((a) => a.id === id);
    // 지출·수입에는 '없음'이 없으므로 이체에서 '없음'을 고른 채 유형을 바꾸면 기본 자산으로
    if (!(ok(asset) || (asset === '' && type === 'move'))) setAsset(assets[0]?.id ?? null);
    if (!(ok(toAsset) || toAsset === '')) setToAsset(assets[1]?.id ?? assets[0]?.id ?? null);
  }, [assets, asset, toAsset, type]);

  const submit = async (e) => {
    e.preventDefault();
    const amount = parseAmount(amt);
    if (!amount) { toast('금액을 입력해 주세요', false); amtRef.current?.focus(); return; }
    if (type === 'move' && asset && asset === toAsset) { toast('출금·입금 자산이 같아요', false); return; }
    if (type === 'move' && assets.length > 0 && !asset && !toAsset) { toast('출금·입금 자산 중 하나는 골라 주세요', false); return; }
    setBusy(true);
    const { error } = await supabase.from('transactions').insert({
      type, amount, date,
      category_id: cat || null,
      asset_id: asset || null,
      to_asset_id: type === 'move' ? toAsset || null : null,
      memo: memo.trim() || null,
      tags: mergeTags(tags, tagDraft),
      is_fixed: type === 'out' && fixed,
    });
    setBusy(false);
    if (error) { toast(error.message, false); return; }
    toast(`${type === 'out' && fixed ? '고정지출' : TYPE_LABEL[type]} ${amt}원 등록`);
    setAmt(''); setMemo(''); setTags([]); setTagDraft(''); setFixed(false);
    touch();
    if (onDone) onDone();
    else amtRef.current?.focus();
  };

  return (
    <form aria-label="새 내역 등록" className={'entry' + (sheet ? ' bare' : '')} onSubmit={submit}>
      {!sheet && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 className="mono" style={{ margin: 0, fontSize: desktop ? 14 : 13, fontWeight: 500, color: 'var(--green)' }}>&gt; new entry_</h2>
          {!desktop && <span className="mono" style={{ fontSize: 12, color: 'var(--fg-3)' }}>⏎ 등록</span>}
        </div>
      )}

      <TypeSeg value={type} onChange={setType} />

      <div className="field">
        <label className="lbl" htmlFor={p + 'amt'}>금액</label>
        <div className="amt-wrap">
          <input id={p + 'amt'} ref={amtRef} className="inp" inputMode="numeric" placeholder="0" autoComplete="off" autoFocus={sheet}
            value={amt} onChange={(e) => setAmt(formatAmountInput(e.target.value))} />
          <span className="won">원</span>
        </div>
      </div>

      <div className="grid2">
        {/* 날짜는 모바일에서 잘리지 않도록 한 줄 전체 사용 */}
        <div className="field span2">
          <label className="lbl" htmlFor={p + 'dt'}>날짜</label>
          <input id={p + 'dt'} type="date" className="inp mono" value={date} onChange={(e) => setDate(e.target.value || today())} />
        </div>
        <div className={'field' + (type === 'move' ? ' span2' : '')}>
          <label className="lbl" htmlFor={p + 'cat'}>카테고리</label>
          <select id={p + 'cat'} className="inp" value={cat} onChange={(e) => setCat(e.target.value)}>
            {cats.length === 0 && <option value="">없음</option>}
            {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {type === 'move' ? (
          <>
            <div className="field">
              <label className="lbl" htmlFor={p + 'as'}>출금 자산</label>
              <select id={p + 'as'} className="inp" value={asset ?? ''} onChange={(e) => setAsset(e.target.value)}>
                <option value="">없음</option>
                {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="lbl" htmlFor={p + 'to'}>입금 자산</label>
              <select id={p + 'to'} className="inp" value={toAsset ?? ''} onChange={(e) => setToAsset(e.target.value)}>
                <option value="">없음</option>
                {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          </>
        ) : (
          <div className="field">
            <label className="lbl" htmlFor={p + 'as'}>자산</label>
            <select id={p + 'as'} className="inp" value={asset ?? ''} onChange={(e) => setAsset(e.target.value)}>
              {assets.length === 0 && <option value="">없음</option>}
              {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        )}
      </div>

      <div className="field">
        <label className="lbl" htmlFor={p + 'memo'}>메모</label>
        <input id={p + 'memo'} className="inp" placeholder="무엇에 썼나요?" value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={100} />
      </div>

      <div className="field">
        <label className="lbl" htmlFor={p + 'tag'}>해시태그</label>
        <TagInput id={p + 'tag'} tags={tags} onTags={setTags} draft={tagDraft} onDraft={setTagDraft} />
      </div>

      {type === 'out' && (
        <label className="fixed-chk">
          <input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} />
          <span>
            <span className="t">고정지출로 등록</span>
            <span className="d">가계부 고정지출 합계에 포함 · 대시보드에서 제외 가능</span>
          </span>
        </label>
      )}

      <button type="submit" className="btn-primary" style={{ height: 48 }} disabled={busy}>
        {busy ? '등록 중…' : '등록하기'}
        {desktop && <span className="mono" style={{ fontSize: 13, fontWeight: 500 }}>⏎</span>}
      </button>
    </form>
  );
}
