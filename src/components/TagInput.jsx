import { useMemo, useRef, useState } from 'react';
import { useTagList } from '../lib/store';
import { mergeTags, normalizeTag, TAG_MAX } from '../lib/format';
import { XIcon } from './ui';

/**
 * 해시태그 입력: 공백·쉼표·Enter 로 태그 확정, 빈 칸에서 Backspace 로 마지막 태그 삭제
 * draft(입력 중 텍스트)는 부모가 들고 있다가 저장 시 mergeTags(tags, draft) 로 합친다
 */
export default function TagInput({ id, tags, onTags, draft, onDraft }) {
  const all = useTagList();
  const [focus, setFocus] = useState(false);
  const inpRef = useRef();
  const full = tags.length >= TAG_MAX;

  const commit = (text) => { onTags(mergeTags(tags, text)); onDraft(''); };

  const onChange = (e) => {
    const v = e.target.value;
    if (/[\s,]/.test(v)) {
      const parts = v.split(/[\s,]+/);
      const rest = parts.pop(); // 마지막 조각은 아직 입력 중
      onTags(mergeTags(tags, parts.join(' ')));
      onDraft(rest);
    } else onDraft(v);
  };

  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && normalizeTag(draft)) { e.preventDefault(); commit(draft); }
    else if (e.key === 'Backspace' && !draft && tags.length) onTags(tags.slice(0, -1));
  };

  const q = normalizeTag(draft).toLowerCase();
  const sugs = useMemo(
    () => all.filter((t) => !tags.includes(t) && (!q || t.toLowerCase().includes(q))).slice(0, 8),
    [all, tags, q]
  );

  return (
    <>
      <div className="tag-box" onClick={() => inpRef.current?.focus()}>
        {tags.map((t) => (
          <span key={t} className="tag-chip">
            #{t}
            <button type="button" aria-label={`#${t} 태그 삭제`} onClick={(e) => { e.stopPropagation(); onTags(tags.filter((x) => x !== t)); }}>
              <XIcon size={12} />
            </button>
          </span>
        ))}
        <input
          id={id} ref={inpRef} autoComplete="off" enterKeyHint="done"
          placeholder={tags.length ? '' : full ? '' : '#여행 #친구'}
          disabled={full} value={draft} onChange={onChange} onKeyDown={onKeyDown}
          onFocus={() => setFocus(true)}
          onBlur={() => { setFocus(false); if (normalizeTag(draft)) commit(draft); }}
        />
      </div>
      {focus && !full && sugs.length > 0 && (
        <div className="tag-sug" aria-label="최근 태그">
          {sugs.map((t) => (
            // mousedown 기본동작을 막아 입력창 포커스(추천 목록)를 유지
            <button key={t} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => commit(t)}>#{t}</button>
          ))}
        </div>
      )}
    </>
  );
}
