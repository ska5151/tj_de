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
// 기간 설정(cfg)은 숫자(매월 기준일) 또는 { day, overrides } — overrides: { 'YYYY-MM'(표시 월 = 시작일이 속한 달): 시작일 }
// 특정 월만 시작일을 바꾸면 그 달의 시작과 직전 달의 끝이 함께 움직여 기간이 빈틈없이 이어진다.
// key 는 기본 기준일로만 정해져 저장 데이터(fixed_payments.period 등)와의 연결은 그대로 유지된다.
const lastDay = (y, m0) => new Date(y, m0 + 1, 0).getDate();
const clampDate = (y, m0, d) => new Date(y, m0, Math.min(d, lastDay(y, m0)));

const cfgOf = (c) =>
  c && typeof c === 'object' ? { day: c.day || 1, ov: c.overrides || {} } : { day: c || 1, ov: {} };

/** profile → 기간 설정 */
export const periodCfg = (profile) => ({
  day: profile?.period_start_day ?? 1,
  overrides: profile?.period_overrides ?? {},
});

/** 표시 월(label) 기간의 시작 날짜 (특정 월 설정 우선) */
function labelStart(label, cfg) {
  const [y, m] = label.split('-').map(Number);
  return clampDate(y, m - 1, cfg.ov[label] ?? cfg.day);
}
const keyToLabel = (key, day) => (day <= 1 ? key : shiftPeriod(key, -1));
const labelToKey = (label, day) => (day <= 1 ? label : shiftPeriod(label, 1));

export function periodRange(key, c = 1) {
  const cfg = cfgOf(c);
  const label = keyToLabel(key, cfg.day);
  const e = labelStart(shiftPeriod(label, 1), cfg);
  e.setDate(e.getDate() - 1);
  return { start: ymd(labelStart(label, cfg)), end: ymd(e) };
}

export function shiftPeriod(key, delta) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function periodOf(dateStr, c = 1) {
  const cfg = cfgOf(c);
  let label = dateStr.slice(0, 7);
  if (dateStr < ymd(labelStart(label, cfg))) label = shiftPeriod(label, -1);
  return labelToKey(label, cfg.day);
}

/**
 * 화면 표시용 월 = 기간 시작일이 속한 달
 * 예) 기준일 25일, key "2026-11"(10/25 ~ 11/24) → "2026-10"
 * key 자체는 저장 데이터(fixed_payments.period 등)와 맞물려 있어 그대로 두고 표시만 바꾼다
 */
export const periodLabel = (key, c = 1) => keyToLabel(key, cfgOf(c).day);

/** 표시 월 → key */
export const periodKeyOfLabel = (label, c = 1) => labelToKey(label, cfgOf(c).day);

export const currentPeriod = (c = 1) => periodOf(today(), c);

/** 기간 안에서 고정지출 결제일(매월 day일)이 해당하는 날짜 — 특정 월 설정으로 기간이 짧아 없으면 가까운 경계일 */
export function dueDateInPeriod(key, c, day) {
  const cfg = cfgOf(c);
  const label = keyToLabel(key, cfg.day);
  const r = periodRange(key, c);
  const [y, m] = label.split('-').map(Number);
  const a = clampDate(y, m - 1, day);
  const b = clampDate(y, m, day);
  for (const d of [a, b]) if (ymd(d) >= r.start && ymd(d) <= r.end) return d;
  return ymd(a) > r.end ? parseYmd(r.end) : ymd(b) < r.start ? parseYmd(r.start) : parseYmd(r.end);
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
