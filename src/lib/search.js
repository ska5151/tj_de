import { parseAmount } from './format';

/**
 * 검색어 → 내역 판별 함수. 빈 검색어면 null
 * - 띄어쓰기로 나눈 단어를 모두 포함해야 일치 (AND)
 * - 일반 단어: 메모 · 카테고리 · 자산 이름 · 해시태그 중 하나에 포함
 * - "#여행": 해시태그만 검색
 * - "12000" · "12,000" · "12,000원": 금액이 정확히 같은 내역도 일치
 * texts(t): 메모 외에 검색할 이름들 (카테고리 · 자산)
 */
export function txMatcher(q, texts) {
  const words = String(q).trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return null;
  const tests = words.map((w) => {
    const tagOnly = w.startsWith('#');
    const s = w.replace(/^#+/, '');
    const num = /^[\d,]+원?$/.test(s) ? parseAmount(s) : 0;
    return (t) => {
      if (!s) return true; // "#" 만 입력한 경우
      const tag = (t.tags || []).some((x) => x.toLowerCase().includes(s));
      if (tagOnly) return tag;
      return tag
        || (num > 0 && Number(t.amount) === num)
        || (t.memo || '').toLowerCase().includes(s)
        || texts(t).some((x) => x.toLowerCase().includes(s));
    };
  });
  return (t) => tests.every((f) => f(t));
}

/** 내역 목록의 구분별 합계 (검색 결과 요약용) */
export function sumByType(list) {
  const s = { in: 0, out: 0, move: 0 };
  list.forEach((t) => { s[t.type] += Number(t.amount); });
  return s;
}
