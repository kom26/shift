import { useEffect, useState, type RefObject } from "react";

/**
 * 画面の下から出ているキーボードの高さ。iPhone の Safari はキーボードで画面を縮めず上に重ねるので、
 * 見えている範囲(visualViewport)との差で求める。キーボードがなければ 0
 */
export function keyboardInset(): number {
  const vv = window.visualViewport;
  if (!vv) return 0;
  const inset = window.innerHeight - vv.height - vv.offsetTop;
  // ツールバーの出入りくらいの差は、キーボードとみなさない
  return inset > 80 ? Math.round(inset) : 0;
}

/** キーボードの高さ(出入りに合わせて変わる) */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(keyboardInset);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => setInset(keyboardInset());
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, []);
  return inset;
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * active の間、要素の下端がキーボードに隠れないよう、入っている一覧をスクロールする(iOS 版の scrollToBottom)。
 * キーボードの出る早さは一定でないので、見えている範囲が変わるたびと、少し間をおいて数回合わせる(見えていれば動かない)
 */
export function useRevealAboveKeyboard(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return;
    const vv = window.visualViewport;
    const reveal = () => {
      const el = ref.current;
      if (!el) return;
      const sc = scrollParent(el);
      if (!sc) return;
      const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
      const visibleTop = Math.max(sc.getBoundingClientRect().top, vv?.offsetTop ?? 0);
      const r = el.getBoundingClientRect();
      // 下端を見せたいが、上端が見える範囲より上に出ていくほどは動かさない
      const shift = Math.min(r.bottom + 12 - visibleBottom, r.top - visibleTop - 8);
      if (shift > 1) sc.scrollBy({ top: shift, behavior: "smooth" });
    };
    // 一覧の下の余白(キーボードの高さ)が描かれてから合わせる
    const later = () => requestAnimationFrame(() => requestAnimationFrame(reveal));
    later();
    const timers = [250, 600].map((ms) => window.setTimeout(reveal, ms));
    vv?.addEventListener("resize", later);
    return () => {
      timers.forEach(clearTimeout);
      vv?.removeEventListener("resize", later);
    };
  }, [active, ref]);
}
