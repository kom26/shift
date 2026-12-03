import { GripHorizontal } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { haptic } from "../../platform/haptics";

/**
 * 並べ替えのできる行の並び(List の .onMove と、編集モードの「≡」)。
 * 右端のつまみを押して上下に動かし、離したところに入れる。onMove は SwiftUI と同じ(元の添字、入れる前の位置)
 */
export function ReorderList<T>({ items, keyOf, render, editing, onMove, rowHeight = 44 }: {
  items: T[]; keyOf: (t: T) => string; render: (t: T, i: number) => ReactNode; editing: boolean;
  onMove: (source: number[], destination: number) => void; rowHeight?: number;
}) {
  const [dragging, setDragging] = useState<{ from: number; dy: number } | null>(null);
  const start = useRef(0);
  const target = dragging ? Math.max(0, Math.min(items.length - 1, dragging.from + Math.round(dragging.dy / rowHeight))) : -1;
  return (
    <div>
      {items.map((t, i) => {
        let shift = 0;
        if (dragging) {
          if (i === dragging.from) shift = dragging.dy;
          else if (dragging.from < target && i > dragging.from && i <= target) shift = -rowHeight;
          else if (dragging.from > target && i < dragging.from && i >= target) shift = rowHeight;
        }
        return (
          <div key={keyOf(t)} style={{ position: dragging ? "relative" : "static", transform: shift ? `translateY(${shift}px)` : undefined, transition: dragging && i === dragging.from ? "none" : "transform 150ms", zIndex: dragging ? (dragging.from === i ? 2 : 1) : undefined, background: "var(--secondary-system-grouped-background)", boxShadow: dragging?.from === i ? "0 2px 10px rgb(0 0 0 / 0.15)" : "none" }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              <div style={{ flex: 1, minWidth: 0 }}>{render(t, i)}</div>
              {editing && (
                <span
                  aria-label="並べ替え"
                  onPointerDown={(e) => {
                    start.current = e.clientY;
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    setDragging({ from: i, dy: 0 });
                    haptic("light");
                  }}
                  onPointerMove={(e) => dragging && setDragging({ from: dragging.from, dy: e.clientY - start.current })}
                  onPointerUp={() => {
                    if (dragging && target !== dragging.from) onMove([dragging.from], target > dragging.from ? target + 1 : target);
                    setDragging(null);
                  }}
                  onPointerCancel={() => setDragging(null)}
                  style={{ padding: "0 16px", height: rowHeight, display: "flex", alignItems: "center", color: "var(--tertiary-label)", touchAction: "none" }}
                >
                  <GripHorizontal size={20} />
                </span>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
