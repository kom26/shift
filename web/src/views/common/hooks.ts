import { useLayoutEffect, useRef, useState } from "react";
import { gesture } from "../../platform/gesture";
import { haptic } from "../../platform/haptics";

/** 要素の大きさ(GeometryReader の代わり) */
export function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { width: number; height: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setSize((s) => (s.width === r.width && s.height === r.height ? s : { width: r.width, height: r.height }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

/**
 * タップと長押し(onTapGesture + onLongPressGesture)。
 * 長押しは duration 秒。指が slop より動いたら、どちらにもしない(スワイプ・スクロール)
 */
export function useTapAndLongPress(onTap: () => void, onLongPress?: () => void, duration = 0.45, slop = 10) {
  const s = useRef<{ timer: number; x: number; y: number; done: boolean } | null>(null);
  const latest = useRef({ onTap, onLongPress });
  latest.current = { onTap, onLongPress };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      const timer = window.setTimeout(() => {
        if (!s.current || !latest.current.onLongPress || gesture.claimed) return;
        s.current.done = true;
        haptic("medium");
        latest.current.onLongPress();
      }, duration * 1000);
      s.current = { timer, x: e.clientX, y: e.clientY, done: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const c = s.current;
      if (c && Math.hypot(e.clientX - c.x, e.clientY - c.y) > slop) {
        window.clearTimeout(c.timer);
        s.current = null;
      }
    },
    onPointerUp: () => {
      const c = s.current;
      if (!c) return;
      window.clearTimeout(c.timer);
      if (!c.done && !gesture.claimed) latest.current.onTap();
      s.current = null;
    },
    onPointerCancel: () => {
      if (s.current) window.clearTimeout(s.current.timer);
      s.current = null;
    },
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}
