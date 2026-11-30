import { useSyncExternalStore } from 'react';

/*
 * PWA 설치 상태
 * - installed : 이미 설치된 앱으로 실행 중 (또는 방금 설치함)
 * - available : 브라우저가 설치 가능하다고 알려줌 (beforeinstallprompt) → 설치 버튼
 * - ios       : iOS Safari — 설치 API 가 없어 공유 → '홈 화면에 추가' 안내
 * - insecure  : HTTPS 가 아님 (localhost 제외) — 설치 불가
 * - waiting   : 그 밖 — 아직 조건 미충족이거나 이 브라우저가 설치 버튼을 지원하지 않음
 *
 * beforeinstallprompt 는 페이지 로드 직후 한 번 오므로 앱 시작 시(main.jsx) 바로 리스너를 단다
 */
let deferred = null; // 브라우저가 넘겨준 설치 프롬프트
let installed = false;
const subs = new Set();
const emit = () => subs.forEach((f) => f());

const standalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => {
  const ua = navigator.userAgent;
  // iPadOS 13+ 는 Mac 으로 표시됨 → 터치 지원으로 구분
  return /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
};

export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // 브라우저 기본 설치 배너 대신 설정 화면 버튼으로
    deferred = e;
    emit();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installed = true;
    emit();
  });
  window.matchMedia?.('(display-mode: standalone)').addEventListener?.('change', emit);

  // 서비스 워커 — 개발 서버에선 캐시가 수정 사항을 가리지 않도록 등록하지 않음
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch((err) => console.warn('[sw] 등록 실패', err));
    });
  }
}

function getState() {
  if (installed || standalone()) return 'installed';
  if (deferred) return 'available';
  if (!window.isSecureContext) return 'insecure';
  if (isIos()) return 'ios';
  return 'waiting';
}

const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

/** 설치를 띄움. 결과: 'accepted' | 'dismissed' | null(띄울 수 없음) */
async function install() {
  const e = deferred;
  if (!e) return null;
  deferred = null; // 프롬프트는 한 번만 쓸 수 있음
  e.prompt();
  const { outcome } = await e.userChoice;
  if (outcome === 'accepted') installed = true;
  emit();
  return outcome;
}

export function useInstall() {
  const state = useSyncExternalStore(subscribe, getState);
  return { state, install };
}
