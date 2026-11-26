import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 드래그로 목록 순서 바꾸기 (마우스 · 터치 공통, pointer events)
 * - 핸들을 잡고 위아래로 끌면 목록이 실시간으로 재배치되고, 놓는 순간 onCommit(ids) 호출
 * - 핸들에 포커스가 있을 때 ↑/↓ 키로도 한 칸씩 이동
 *
 * 이동·놓기는 window 에서 받는다. 재배치 중 React 가 DOM 노드를 옮기면
 * 핸들의 pointer capture 가 풀려 pointerup 을 놓치기 때문 (→ 저장 안 되던 원인)
 *
 * const { view, dragId, itemRef, handleProps } = useDragSort(items, onCommit);
 */
export function useDragSort(items, onCommit) {
  const [order, setOrder] = useState(null); // 드래그 중 임시 순서 (id 배열)
  const [dragId, setDragId] = useState(null);
  const els = useRef(new Map());
  const drag = useRef(null); // { id, ids, start: 드래그 시작 시 순서 }
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  const cleanupRef = useRef(null);

  const byId = new Map(items.map((i) => [i.id, i]));
  const view = order ? order.map((id) => byId.get(id)).filter(Boolean) : items;

  const itemRef = useCallback((id) => (el) => {
    if (el) els.current.set(id, el);
    else els.current.delete(id);
  }, []);

  // 언마운트 시 리스너 정리
  useEffect(() => () => cleanupRef.current?.(), []);

  const start = (id, e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    const ids = items.map((i) => i.id);
    drag.current = { id, ids, start: ids };
    setOrder(ids);
    setDragId(id);

    const move = (ev) => {
      const d = drag.current;
      if (!d) return;
      ev.preventDefault();
      const y = ev.clientY;
      // 화면 가장자리에서 자동 스크롤
      if (y < 60) window.scrollBy(0, -12);
      else if (y > window.innerHeight - 60) window.scrollBy(0, 12);
      // 포인터보다 위에 중앙선이 있는 다른 항목 수 = 새 위치
      let to = 0;
      for (const oid of d.ids) {
        if (oid === d.id) continue;
        const el = els.current.get(oid);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        if (y > r.top + r.height / 2) to++;
      }
      if (to !== d.ids.indexOf(d.id)) {
        const next = d.ids.filter((x) => x !== d.id);
        next.splice(to, 0, d.id);
        d.ids = next;
        setOrder(next);
      }
    };
    const end = (commit) => () => {
      const d = drag.current;
      cleanup();
      drag.current = null;
      setOrder(null);
      setDragId(null);
      if (commit && d && d.ids.some((x, i) => x !== d.start[i])) commitRef.current(d.ids);
    };
    const up = end(true);
    const cancel = end(false);
    const cleanup = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      cleanupRef.current = null;
    };
    cleanupRef.current?.();
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    cleanupRef.current = cleanup;
  };

  const handleProps = (id) => ({
    type: 'button',
    className: 'grip',
    'aria-roledescription': '순서 변경 핸들',
    onPointerDown: (e) => start(id, e),
    onKeyDown: (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      const ids = items.map((i) => i.id);
      const from = ids.indexOf(id);
      const to = from + (e.key === 'ArrowUp' ? -1 : 1);
      if (to < 0 || to >= ids.length) return;
      ids.splice(from, 1);
      ids.splice(to, 0, id);
      onCommit(ids);
    },
  });

  return { view, dragId, itemRef, handleProps };
}

/** sort → created_at 순 정렬 (DB 조회 순서와 동일) */
export const bySort = (a, b) =>
  (a.sort ?? 0) - (b.sort ?? 0) || String(a.created_at ?? '').localeCompare(String(b.created_at ?? ''));
