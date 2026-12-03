import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 吹き出し(SwiftUI の .popover + presentationCompactAdaptation(.popover))。
 * anchor の下(入らなければ上)に出し、外をタップすると閉じる
 */
export function Popover({ open, anchor, onClose, children, width }: {
  open: boolean; anchor: HTMLElement | null; onClose: () => void; children: ReactNode; width: number;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; arrowX: number; below: boolean } | null>(null);
  useLayoutEffect(() => {
    if (!open || !anchor) {
      setPos(null);
      return;
    }
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const h = panel.current?.offsetHeight ?? 0;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const w = Math.min(width, vw - 16);
      const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), vw - w - 8);
      const below = r.bottom + 12 + h <= vh - 8 || r.top - 12 - h < 8;
      const top = below ? r.bottom + 12 : r.top - 12 - h;
      setPos({ left, top: Math.max(8, top), arrowX: r.left + r.width / 2 - left, below });
    };
    place();
    const ro = new ResizeObserver(place);
    if (panel.current) ro.observe(panel.current);
    window.addEventListener("resize", place);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [open, anchor, width]);
  if (!open) return null;
  return createPortal(
    <div style={{ position: "fixed", inset: 0, zIndex: 2000 }} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={panel} role="dialog"
        style={{
          position: "fixed", left: pos?.left ?? -9999, top: pos?.top ?? 0, width: Math.min(width, window.innerWidth - 16), maxHeight: "80vh", overflowY: "auto",
          background: "var(--secondary-system-grouped-background)", borderRadius: 14, boxShadow: "0 10px 40px rgb(0 0 0 / 0.25)",
          visibility: pos ? "visible" : "hidden",
        }}>
        {pos && (
          <span aria-hidden style={{
            position: "absolute", left: pos.arrowX - 8, [pos.below ? "top" : "bottom"]: -7, width: 16, height: 16,
            background: "var(--secondary-system-grouped-background)", transform: "rotate(45deg)", borderRadius: 2,
          }} />
        )}
        <div style={{ position: "relative" }}>{children}</div>
      </div>
    </div>,
    document.body,
  );
}
