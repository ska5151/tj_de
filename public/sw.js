/*
 * 텅장 디버깅 서비스 워커 — PWA 설치 조건 충족 + 오프라인에서도 앱 화면은 열리게
 * - 페이지 이동(index.html): 네트워크 우선, 실패하면 캐시 (배포하면 바로 새 버전)
 * - 빌드 파일(/assets/*, 파일명에 해시): 캐시 우선
 * - 아이콘 등 그 밖의 같은 출처 파일: 네트워크 우선, 실패하면 캐시
 * - Supabase 등 다른 출처 요청 · GET 이 아닌 요청: 손대지 않음 (가계부 데이터는 캐시하지 않음)
 */
const CACHE = 'tj-debug-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const put = async (req, res) => {
  if (res.ok) (await caches.open(CACHE)).put(req, res.clone());
  return res;
};

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // SPA 라 모든 경로가 index.html — 한 키로 저장
    e.respondWith(
      fetch(req).then((res) => put('/index.html', res))
        .catch(async () => (await caches.match('/index.html')) || Response.error()),
    );
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => put(req, res))));
    return;
  }

  e.respondWith(fetch(req).then((res) => put(req, res)).catch(async () => (await caches.match(req)) || Response.error()));
});
