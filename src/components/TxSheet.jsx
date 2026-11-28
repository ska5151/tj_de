import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useData, useFixedTxIds, useToast } from '../lib/store';
import { formatAmountInput, mergeTags, parseAmount, TYPE_LABEL, won } from '../lib/format';
import { Sheet, TypeSeg } from './ui';
import TagInput from './TagInput';

/** 가계부 내역 수정 시트 */
export default function TxSheet({ tx, onClose }) {
  const { categories, assets, touch } = useData();
  const toast = useToast();
  const [type, setType] = useState(tx.type);
  const [amt, setAmt] = useState(won(tx.amount));
  const [date, setDate] = useState(tx.date);
  const [cat, setCat] = useState(tx.category_id ?? '');
  const [asset, setAsset] = useState(tx.asset_id ?? '');
  const [toAsset, setToAsset] = useState(tx.to_asset_id ?? '');
  const [memo, setMemo] = useState(tx.memo ?? '');
  const [tags, setTags] = useState(tx.tags ?? []);
  const [tagDraft, setTagDraft] = useState('');
  const [fixed, setFixed] = useState(!!tx.is_fixed);
  // 고정관리 결제 체크로 등록된 내역은 항상 고정지출 (여기서 해제 불가)
  const linked = !!useFixedTxIds()?.has(tx.id);
  const [busy, setBusy] = useState(false);

  const cats = useMemo(() => categories.filter((c) => c.type === type), [categories, type]);
  // 유형을 바꾸면 그 유형의 카테고리로 맞춤
  useEffect(() => {
    if (cat && !cats.find((c) => c.id === cat)) setCat(cats[0]?.id ?? '');
  }, [cats, cat]);

  const save = async (e) => {
    e.preventDefault();
    const amount = parseAmount(amt);
    if (!amount) { toast('금액을 입력해 주세요', false); return; }
    if (!date) { toast('날짜를 입력해 주세요', false); return; }
    if (type === 'move' && asset && asset === toAsset) { toast('출금·입금 자산이 같아요', false); return; }
    if (type === 'move' && assets.length > 0 && !asset && !toAsset) { toast('출금·입금 자산 중 하나는 골라 주세요', false); return; }
    setBusy(true);
    const { error } = await supabase.from('transactions').update({
      type, amount, date,
      category_id: cat || null,
      asset_id: asset || null,
      to_asset_id: type === 'move' ? toAsset || null : null,
      memo: memo.trim() || null,
      tags: mergeTags(tags, tagDraft),
      is_fixed: type === 'out' && fixed,
    }).eq('id', tx.id);
    setBusy(false);
    if (error) { toast(error.message, false); return; }
    toast(`${TYPE_LABEL[type]} ${won(amount)}원 수정`);
    touch(); // 가계부·자산 잔액 갱신
    onClose();
  };

  const del = async () => {
    if (!window.confirm(`${won(tx.amount)}원 내역을 삭제할까요?`)) return;
    const { error } = await supabase.from('transactions').delete().eq('id', tx.id);
    if (error) { toast(error.message, false); return; }
    toast('내역 삭제');
    touch();
    onClose();
  };

  const assetOptions = (
    <>
      <option value="">없음</option>
      {assets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
    </>
  );

  return (
    <Sheet title="entry edit" onClose={onClose}>
      <form onSubmit={save} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <TypeSeg value={type} onChange={setType} />
        <label className="field"><span className="lbl">금액</span>
          <input className="inp mono" inputMode="numeric" style={{ textAlign: 'right' }} value={amt} onChange={(e) => setAmt(formatAmountInput(e.target.value))} placeholder="0" autoFocus />
        </label>
        <div className="grid2">
          <label className="field span2"><span className="lbl">날짜</span>
            <input type="date" className="inp mono" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className={'field' + (type === 'move' ? ' span2' : '')}><span className="lbl">카테고리</span>
            <select className="inp" value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">{TYPE_LABEL[type]} (미분류)</option>
              {cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          {type === 'move' ? (
            <>
              <label className="field"><span className="lbl">출금 자산</span>
                <select className="inp" value={asset} onChange={(e) => setAsset(e.target.value)}>{assetOptions}</select>
              </label>
              <label className="field"><span className="lbl">입금 자산</span>
                <select className="inp" value={toAsset} onChange={(e) => setToAsset(e.target.value)}>{assetOptions}</select>
              </label>
            </>
          ) : (
            <label className="field"><span className="lbl">자산</span>
              <select className="inp" value={asset} onChange={(e) => setAsset(e.target.value)}>{assetOptions}</select>
            </label>
          )}
        </div>
        <label className="field"><span className="lbl">메모</span>
          <input className="inp" value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="무엇에 썼나요?" maxLength={100} />
        </label>
        <div className="field"><label className="lbl" htmlFor="tx-tag">해시태그</label>
          <TagInput id="tx-tag" tags={tags} onTags={setTags} draft={tagDraft} onDraft={setTagDraft} />
        </div>
        {type === 'out' && (
          <label className="fixed-chk">
            <input type="checkbox" checked={linked || fixed} disabled={linked} onChange={(e) => setFixed(e.target.checked)} />
            <span>
              <span className="t">고정지출</span>
              <span className="d">{linked ? '고정관리에서 결제 체크로 등록된 내역이에요' : '가계부 고정지출 합계에 포함'}</span>
            </span>
          </label>
        )}
        <button className="btn-primary" style={{ height: 48 }} disabled={busy}>{busy ? '저장 중…' : '저장하기'}</button>
        <button type="button" className="ghost danger" onClick={del}>삭제</button>
      </form>
    </Sheet>
  );
}
