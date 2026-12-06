/**
 * 모바일 화면 키보드가 실제로 열려 있는지 body 의 `kb-open` 클래스로 알려 줍니다.
 *
 * 예전에는 "입력칸에 포커스가 있으면" 하단 탭바를 숨겼는데, Android 에서 뒤로 가기로 키보드만 닫으면
 * 포커스가 남아 있어 키보드 없이도 탭바가 사라진 채로 남았습니다(가계부 금액 칸 등).
 * 이제는 입력칸에 포커스가 있고 + 키보드가 화면을 가려 보이는 높이(visualViewport)가 줄었을 때만 숨깁니다.
 */

const NON_TEXT = new Set(['checkbox', 'radio', 'date', 'datetime-local', 'month', 'time', 'week', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image'])
/** 보이는 높이가 이만큼(px) 넘게 줄면 키보드가 열린 것으로 봅니다(주소창이 접히는 정도의 변화는 무시). */
const KEYBOARD_MIN = 120

function isTextField(el) {
  if (!el) return false
  if (el.isContentEditable || el.tagName === 'TEXTAREA') return true
  return el.tagName === 'INPUT' && !NON_TEXT.has((el.type || 'text').toLowerCase())
}

export function watchKeyboard() {
  const vv = window.visualViewport
  if (!vv) return () => {}
  let raf = 0
  const update = () => {
    cancelAnimationFrame(raf)
    raf = requestAnimationFrame(() => {
      const open = isTextField(document.activeElement) && window.innerHeight - vv.height > KEYBOARD_MIN
      document.body.classList.toggle('kb-open', open)
    })
  }
  vv.addEventListener('resize', update)
  window.addEventListener('focusin', update)
  window.addEventListener('focusout', update)
  update()
  return () => {
    cancelAnimationFrame(raf)
    vv.removeEventListener('resize', update)
    window.removeEventListener('focusin', update)
    window.removeEventListener('focusout', update)
    document.body.classList.remove('kb-open')
  }
}
