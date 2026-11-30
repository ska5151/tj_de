import { useState, useSyncExternalStore } from 'react';
import { appName, inApp, inAppState, onInAppChange, platform, retryExternal } from '../lib/inapp';

const DISMISS = 'inapp.dismiss';

/** 앱 안 브라우저 안내 — 바깥 브라우저로 여는 중 / 열었음 / 실패 시 직접 여는 방법 */
export default function InAppNotice() {
  const state = useSyncExternalStore(onInAppChange, inAppState);
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(DISMISS) === '1');
  const [copied, setCopied] = useState(false);
  if (!inApp || hidden) return null;

  const dismiss = () => { sessionStorage.setItem(DISMISS, '1'); setHidden(true); };
  const copy = async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true); }
    catch { window.prompt('주소를 길게 눌러 복사하세요', location.href); }
  };
  const how = platform === 'ios'
    ? <>화면의 <b>⋯</b> 또는 <b>공유</b> 버튼 → <b>‘Safari로 열기’</b> (또는 ‘다른 브라우저로 열기’)</>
    : <>오른쪽 위 <b>⋮</b> 메뉴 → <b>‘다른 브라우저로 열기’</b></>;

  return (
    <div className="backdrop inapp" role="dialog" aria-modal="true" aria-labelledby="inapp-t">
      <div className="sheet">
        <p className="mono" style={{ margin: 0, fontSize: 13, color: 'var(--fg-3)' }}>
          <span className="c-green">$</span> open --browser chrome || edge || default
        </p>
        {state === 'trying' && <h2 id="inapp-t" className="inapp-t">바깥 브라우저로 여는 중…</h2>}
        {state === 'opened' && (
          <>
            <h2 id="inapp-t" className="inapp-t"><span className="c-ok">[ ok ]</span> 바깥 브라우저에서 열었어요</h2>
            <p className="inapp-d">열린 브라우저에서 계속 이용해 주세요. 홈 화면에 앱으로 설치할 수도 있어요.</p>
          </>
        )}
        {state === 'failed' && (
          <>
            <h2 id="inapp-t" className="inapp-t"><span className="c-warn">[warn]</span> {appName} 안에서 열렸어요</h2>
            <p className="inapp-d">앱 안 브라우저에서는 앱 설치가 안 되고 로그인이 자주 풀려요. Chrome · Edge 등으로 열어 주세요.</p>
            <p className="inapp-d">{how}</p>
          </>
        )}
        {state !== 'trying' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button type="button" className="btn-primary" style={{ height: 48 }} onClick={retryExternal}>
              {state === 'opened' ? '다시 열기' : '바깥 브라우저로 다시 시도'}
            </button>
            <button type="button" className="ghost" onClick={copy}>{copied ? '주소를 복사했어요' : '주소 복사'}</button>
            <button type="button" className="ghost" style={{ color: 'var(--fg-3)' }} onClick={dismiss}>여기서 계속 쓰기</button>
          </div>
        )}
      </div>
    </div>
  );
}
