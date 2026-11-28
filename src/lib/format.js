export const TYPES = [
  ['out', '지출'],
  ['in', '수입'],
  ['move', '이체'],
];
export const TYPE_LABEL = { out: '지출', in: '수입', move: '이체' };
// 색 규칙 (styles.css 의 --c-* 토큰): 수입·정상 = 초록, 지출 = 주황, 초과·경고 = 빨강, 이체·고정지출 = 보라, 정보 = 파랑
export const TYPE_COLOR = { out: 'var(--c-out)', in: 'var(--c-in)', move: 'var(--c-move)' };
export const DOW = ['일', '월', '화', '수', '목', '금', '토'];

export const won = (n) => Math.round(Number(n) || 0).toLocaleString('ko-KR');

export const signed = (type, n) =>
  type === 'out' ? '-' + won(n) : type === 'in' ? '+' + won(n) : won(n);

/**
 * 축약 금액 (차트·달력처럼 좁은 곳, 숫자 3자 이내): 900 · 8.5천 · 2.1만 · 27만 · 123만 · 1.2억
 * 상세 금액은 항상 won(n) + '원'
 */
export const wonShort = (n) => {
  n = Math.round(Number(n) || 0);
  const f = (x) => String(Number(x.toFixed(1)));
  if (n < 1000) return String(n);
  if (n < 9950) return f(n / 1000) + '천';
  if (n < 99500) return f(n / 10000) + '만';
  if (n < 99950000) return Math.round(n / 10000) + '만';
  return f(n / 100000000) + '억';
};

/** 예산 사용 단계 — 80% 미만 ok · 80% 이상 warn · 초과 fail · 예산 없음 null */
export const budgetLevel = (spent, budget) =>
  budget > 0 ? (spent > budget ? 'fail' : spent >= budget * 0.8 ? 'warn' : 'ok') : null;
export const LEVEL_TAG = { ok: '[ ok ]', warn: '[warn]', fail: '[fail]' };

export const signedTotal = (n) => (n > 0 ? '+' : n < 0 ? '-' : '') + won(Math.abs(n));

/** "12,345" -> 12345 */
export const parseAmount = (s) => {
  const n = parseInt(String(s).replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : 0;
};
/** typing helper: keeps digits, adds thousand separators */
export const formatAmountInput = (s) => {
  const d = String(s).replace(/[^\d]/g, '').replace(/^0+(?=\d)/, '').slice(0, 13);
  return d ? Number(d).toLocaleString('ko-KR') : '';
};

export const formatPhone = (s) => {
  const d = String(s).replace(/\D/g, '').slice(0, 11);
  if (d.length < 4) return d;
  if (d.length < 8) return d.slice(0, 3) + '-' + d.slice(3);
  if (d.length === 10) return d.slice(0, 3) + '-' + d.slice(3, 6) + '-' + d.slice(6);
  return d.slice(0, 3) + '-' + d.slice(3, 7) + '-' + d.slice(7);
};

const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const today = () => ymd(new Date());
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/* ---------- 월 기준일 기반 기간 ---------- */
// key: "YYYY-MM". startDay=1 → 그 달 1일~말일, startDay=d → 전월 d일 ~ 당월 (d-1)일
const lastDay = (y, m0) => new Date(y, m0 + 1, 0).getDate();
const clampDate = (y, m0, d) => new Date(y, m0, Math.min(d, lastDay(y, m0)));

export function periodRange(key, startDay = 1) {
  const [y, m] = key.split('-').map(Number);
  const m0 = m - 1;
  if (startDay <= 1) {
    return { start: ymd(new Date(y, m0, 1)), end: ymd(new Date(y, m0 + 1, 0)) };
  }
  const s = clampDate(y, m0 - 1, startDay);
  const e = clampDate(y, m0, startDay);
  e.setDate(e.getDate() - 1);
  return { start: ymd(s), end: ymd(e) };
}

export function shiftPeriod(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function periodOf(dateStr, startDay = 1) {
  const d = parseYmd(dateStr);
  let key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  if (startDay > 1 && d.getDate() >= Math.min(startDay, lastDay(d.getFullYear(), d.getMonth()))) {
    key = shiftPeriod(key, 1);
  }
  return key;
}

/**
 * 화면 표시용 월 = 기간 시작일이 속한 달
 * 예) 기준일 25일, key "2026-11"(10/25 ~ 11/24) → "2026-10"
 * key 자체는 저장 데이터(fixed_payments.period 등)와 맞물려 있어 그대로 두고 표시만 바꾼다
 */
export const periodLabel = (key, startDay = 1) => periodRange(key, startDay).start.slice(0, 7);

export const currentPeriod = (startDay = 1) => periodOf(today(), startDay);

/** 기간 안에서 고정지출 결제일(매월 day일)이 해당하는 날짜 */
export function dueDateInPeriod(key, startDay, day) {
  const [y, m] = key.split('-').map(Number);
  const m0 = m - 1;
  if (startDay <= 1 || day < startDay) return clampDate(y, m0, day);
  return clampDate(y, m0 - 1, day);
}

export const daysBetween = (a, b) => Math.round((b - a) / 86400000);

/* ---------- 해시태그 ---------- */
export const TAG_MAX = 10;
/** "#여행 " → "여행" (앞의 #·공백·쉼표 제거, 최대 20자) */
export const normalizeTag = (s) => String(s).replace(/[#\s,]+/g, '').slice(0, 20);
/** 태그 배열 + 입력 중인 텍스트("#여행 #친구")를 합쳐 중복 없는 태그 배열로 */
export function mergeTags(tags, text = '') {
  const out = [];
  [...(tags || []), ...String(text).split(/[\s,#]+/)].forEach((t) => {
    const n = normalizeTag(t);
    if (n && !out.includes(n) && out.length < TAG_MAX) out.push(n);
  });
  return out;
}
