/*
 * 앱 안 브라우저(카카오톡 · 네이버 · 인스타그램 등)에서 링크를 열면 바깥 브라우저로 넘김
 * — 앱 안 브라우저에서는 PWA 설치가 안 되고 로그인도 자주 풀림
 *
 * 순서: Chrome → Edge → 기본 브라우저
 * - Android: intent:// 로 패키지를 지정해 실행. 없으면 browser_fallback_url(= 이 페이지)로 돌아와 다음 단계
 * - iOS: googlechromes:// → microsoft-edge-https:// → (카카오톡 · 라인만) 기본 브라우저(Safari)
 * - 앱이 안 열리고 페이지가 그대로면 잠시 뒤 다음 단계로 넘어감
 * - 다 실패하면 안내 화면(InAppNotice)에서 직접 여는 방법을 보여줌
 * 진행 단계는 sessionStorage 에 저장 (fallback 으로 페이지가 다시 열려도 이어서 진행)
 */
const KEY = 'inapp.step';
const WAIT = 1500; // 앱이 열리는지 기다리는 시간 (ms)

const ua = navigator.userAgent;
const android = /android/i.test(ua);
const ios = /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
const kakao = /KAKAOTALK/i.test(ua);
const line = /\bLine\//i.test(ua);

/** 앱 안 브라우저 여부 — 알려진 앱 + 안드로이드 WebView 표시(; wv) */
export const inApp =
  /KAKAOTALK|KAKAOSTORY|NAVER\(inapp|Instagram|FBAN|FBAV|FB_IAB|DaumApps|everytimeApp|BAND\/|\bLine\/|Snapchat|Twitter/i.test(ua) ||
  (android && /; wv\)/.test(ua));

export const appName = kakao ? '카카오톡' : line ? '라인' : /NAVER\(inapp/i.test(ua) ? '네이버' : /Instagram/i.test(ua) ? '인스타그램'
  : /FBAN|FBAV|FB_IAB/i.test(ua) ? '페이스북' : /BAND\//i.test(ua) ? '밴드' : '앱';
export const platform = ios ? 'ios' : android ? 'android' : 'other';

const here = () => location.href;
const noScheme = () => location.href.replace(/^https?:\/\//, '');

/** Android intent:// — pkg 가 없으면 기본 브라우저(선택 창) */
const intent = (pkg) =>
  `intent://${noScheme()}#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;` +
  (pkg ? `package=${pkg};` : '') +
  `S.browser_fallback_url=${encodeURIComponent(here())};end`;

/** 기본 브라우저로 여는 앱별 방법 (없으면 null) */
function openDefault() {
  if (kakao) return `kakaotalk://web/openExternal?url=${encodeURIComponent(here())}`;
  if (line) {
    const u = new URL(here());
    u.searchParams.set('openExternalBrowser', '1');
    return u.href;
  }
  return android ? intent(null) : null;
}

const STEPS = android
  ? [() => intent('com.android.chrome'), () => intent('com.microsoft.emmx'), openDefault]
  : ios
    ? [() => 'googlechromes://' + noScheme(), () => 'microsoft-edge-https://' + noScheme(), openDefault]
    : [];

let timer;
const subs = new Set();
const emit = () => subs.forEach((f) => f());
export const onInAppChange = (f) => { subs.add(f); return () => subs.delete(f); };

const getStep = () => Number(sessionStorage.getItem(KEY) || 0);
const setStep = (n) => { sessionStorage.setItem(KEY, String(n)); emit(); };
/** 'trying' = 바깥 브라우저 여는 중 · 'failed' = 다 실패 · 'opened' = 바깥 브라우저로 넘어감 */
export const inAppState = () => {
  const s = sessionStorage.getItem(KEY);
  return s === 'opened' ? 'opened' : getStep() >= STEPS.length ? 'failed' : 'trying';
};

function next() {
  clearTimeout(timer);
  const n = getStep();
  if (n >= STEPS.length) { emit(); return; }
  setStep(n + 1);
  const url = STEPS[n]();
  if (!url) { next(); return; }
  timer = setTimeout(() => { if (!document.hidden) next(); }, WAIT);
  location.href = url;
}

// 다른 앱(브라우저)이 열리면 페이지가 가려짐 → 성공으로 보고 진행 멈춤
document.addEventListener('visibilitychange', () => {
  if (document.hidden && inApp && inAppState() === 'trying' && getStep() > 0) {
    clearTimeout(timer);
    sessionStorage.setItem(KEY, 'opened');
    emit();
  }
});

/** 처음부터 다시 시도 (안내 화면의 버튼) */
export function retryExternal() {
  sessionStorage.setItem(KEY, '0');
  next();
}

/** 앱 시작 시 호출 — 앱 안 브라우저면 바로 바깥 브라우저 열기 시작 */
export function escapeInApp() {
  if (!inApp || !STEPS.length) return;
  if (inAppState() === 'trying') next();
}
