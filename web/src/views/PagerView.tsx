import { useEffect, useRef, useState, type ReactNode } from "react";
import { drag } from "../state/drag";
import { gesture } from "../platform/gesture";
import { haptic } from "../platform/haptics";
import { useSize } from "./common/hooks";

/** ヘッダーの ‹ › ボタンからページャへスライドを依頼するコマンド */
export interface PagerCommand {
  direction: number;
  id: number;
}

/** 動き出しとみなす最小移動量(px) */
const moveThreshold = 4;

/**
 * 3ページ横並びのページャ(PagerView.swift)。左右のスワイプで前後の期間へ。
 * 横にあふれてスクロールする帯(data-pager-lock)の上で始めたスワイプでは、ページを送らない
 */
export function PagerView({ prev, current, next, command, onCommandDone, onCommit }: {
  prev: ReactNode; current: ReactNode; next: ReactNode;
  command: PagerCommand | null; onCommandDone: () => void;
  onCommit: (direction: number) => void;
}) {
  const [ref, size] = useSize<HTMLDivElement>();
  const w = size.width;
  const [dragX, setDragX] = useState(0);
  const [animating, setAnimating] = useState(false);
  const g = useRef<{ x: number; y: number; t: number; active: boolean; blocked: boolean; id: number; lastX: number; lastT: number; vx: number } | null>(null);
  const committing = useRef(false);

  /** direction: +1 = 次の期間 (左へスライド), -1 = 前の期間 */
  const slide = (direction: number) => {
    if (committing.current || w === 0) return;
    haptic("light");
    committing.current = true;
    setAnimating(true);
    setDragX(direction > 0 ? -w : w);
    window.setTimeout(() => {
      setAnimating(false);
      onCommit(direction);
      setDragX(0);
      committing.current = false;
    }, 250);
  };

  useEffect(() => {
    if (!command) return;
    if (!g.current?.active) slide(command.direction);
    onCommandDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command]);

  const onPointerDown = (e: React.PointerEvent) => {
    const blocked = !!(e.target as HTMLElement).closest("[data-pager-lock]");
    g.current = { x: e.clientX, y: e.clientY, t: e.timeStamp, active: false, blocked, id: e.pointerId, lastX: e.clientX, lastT: e.timeStamp, vx: 0 };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s || s.blocked || committing.current || drag.isDragging) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    const dt = e.timeStamp - s.lastT;
    if (dt > 0) s.vx = (e.clientX - s.lastX) / dt;
    s.lastX = e.clientX;
    s.lastT = e.timeStamp;
    if (!s.active) {
      if (Math.hypot(dx, dy) < moveThreshold || Math.abs(dx) <= Math.abs(dy)) return;
      s.active = true;
      gesture.claimed = true;
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // つかめなくても、そのまま動かす
      }
    }
    setDragX(dx);
  };
  const finish = (e: React.PointerEvent, cancelled: boolean) => {
    const s = g.current;
    g.current = null;
    if (!s?.active) return;
    gesture.claimed = false;
    const dx = e.clientX - s.x;
    // 速いスワイプは、指を離したあとに進む分も見る(predictedEndTranslation の代わり)
    const predicted = dx + s.vx * 200;
    if (!cancelled && (Math.abs(dx) > w * 0.25 || Math.abs(predicted) > w * 0.5)) {
      slide(dx < 0 ? 1 : -1);
    } else {
      setAnimating(true);
      setDragX(0);
      window.setTimeout(() => setAnimating(false), 250);
    }
  };

  return (
    <div
      ref={ref}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(e) => finish(e, false)}
      onPointerCancel={(e) => finish(e, true)}
      style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden", touchAction: "pan-y" }}
    >
      <div
        style={{
          display: "flex", width: w * 3, height: "100%",
          transform: `translateX(${-w + dragX}px)`,
          transition: animating ? "transform 250ms cubic-bezier(0.2, 0.9, 0.3, 1)" : "none",
        }}
      >
        {[prev, current, next].map((page, i) => (
          <div key={i} style={{ width: w, height: "100%", overflow: "hidden", flex: "none" }}>
            {w > 0 && page}
          </div>
        ))}
      </div>
    </div>
  );
}
