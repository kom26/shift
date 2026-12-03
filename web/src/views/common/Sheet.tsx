import { createContext, useContext, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * 下から出るシート(SwiftUI の .sheet + presentationDetents)。
 * medium は画面の半分、large は上に少しすき間を残した全画面。つまみを上下にドラッグして高さを変え、下げきると閉じる
 */
export type Detent = "medium" | "large";

interface SheetCtx {
  close: () => void;
  detent: Detent;
  setDetent: (d: Detent) => void;
}

const SheetContext = createContext<SheetCtx | null>(null);

/** シートの中から、閉じる・高さを変える(@Environment(\.dismiss) の代わり) */
export function useSheet(): SheetCtx {
  const c = useContext(SheetContext);
  if (!c) return { close: () => {}, detent: "large", setDetent: () => {} };
  return c;
}

/** 開いた順の番号。あとから開いたシートほど上に重ねる(作られた順ではなく、開いた順) */
let openSeq = 0;

export function Sheet({
  open, onClose, children, detents = ["large"], detent: controlled, onDetentChange,
  backgroundInteraction = false, dragIndicator, background = "var(--system-grouped-background)", interactiveDismiss = true, fullScreen = false,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  detents?: Detent[];
  detent?: Detent;
  onDetentChange?: (d: Detent) => void;
  /** medium のあいだ、後ろの画面にも触れる(presentationBackgroundInteraction(.enabled(upThrough: .medium))) */
  backgroundInteraction?: boolean;
  dragIndicator?: boolean;
  background?: string;
  /** 下げて閉じられるか(interactiveDismissDisabled の反対) */
  interactiveDismiss?: boolean;
  /** 全画面(fullScreenCover) */
  fullScreen?: boolean;
}) {
  const [local, setLocal] = useState<Detent>(detents[0]);
  const detent = controlled ?? local;
  const setDetent = (d: Detent) => {
    if (!detents.includes(d)) return;
    setLocal(d);
    onDetentChange?.(d);
  };
  // 開くとき・閉じるときの動き
  const [mounted, setMounted] = useState(open);
  const [depth, setDepth] = useState(() => (open ? ++openSeq : 0));
  const [shown, setShown] = useState(false);
  useLayoutEffect(() => {
    if (open) {
      setDepth(++openSeq);
      setMounted(true);
      requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    } else if (mounted) {
      setShown(false);
      const t = window.setTimeout(() => setMounted(false), 300);
      return () => window.clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const [dragY, setDragY] = useState(0);
  const g = useRef<{ y: number; started: boolean } | null>(null);
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const mediumH = Math.round(vh * 0.5);
  const topGap = fullScreen ? 0 : 10;

  if (!mounted) return null;

  const isMedium = detent === "medium" && !fullScreen;
  const height = fullScreen ? "100%" : isMedium ? `${mediumH}px` : `calc(100% - var(--safe-top) - ${topGap}px)`;
  const dim = !isMedium || !backgroundInteraction;

  const onPointerDown = (e: React.PointerEvent) => {
    if (!interactiveDismiss && detents.length < 2) return;
    g.current = { y: e.clientY, started: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (!g.current) return;
    const dy = e.clientY - g.current.y;
    if (!g.current.started && Math.abs(dy) < 4) return;
    g.current.started = true;
    setDragY(dy);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const s = g.current;
    g.current = null;
    if (!s?.started) return;
    const dy = e.clientY - s.y;
    setDragY(0);
    if (dy < -60 && detents.includes("large")) setDetent("large");
    else if (dy > 60) {
      if (detent === "large" && detents.includes("medium")) setDetent("medium");
      else if (interactiveDismiss) onClose();
    }
  };

  const panel: CSSProperties = {
    position: "absolute", left: 0, right: 0, bottom: 0, height, background,
    borderRadius: fullScreen ? 0 : "12px 12px 0 0", overflow: "hidden", display: "flex", flexDirection: "column",
    transform: `translateY(${shown ? Math.max(dragY, isMedium ? -40 : 0) : vh}px)`,
    transition: g.current?.started ? "none" : "transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1), height 300ms cubic-bezier(0.2, 0.9, 0.3, 1)",
    boxShadow: dim ? "none" : "0 -2px 16px rgb(0 0 0 / 0.15)", pointerEvents: "auto",
    paddingBottom: "var(--safe-bottom)",
  };

  return createPortal(
    <SheetContext.Provider value={{ close: onClose, detent, setDetent }}>
      <div style={{ position: "fixed", inset: 0, zIndex: 100 + depth, pointerEvents: dim ? "auto" : "none" }}>
        {dim && (
          <div
            onClick={() => interactiveDismiss && onClose()}
            style={{ position: "absolute", inset: 0, background: "rgb(0 0 0 / 0.35)", opacity: shown ? 1 : 0, transition: "opacity 300ms" }}
          />
        )}
        <div role="dialog" aria-modal={dim} style={panel}>
          {(dragIndicator || detents.length > 1) && (
            <div onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
              style={{ position: "absolute", top: 0, left: 0, right: 0, height: 20, display: "flex", justifyContent: "center", paddingTop: 5, zIndex: 2, touchAction: "none" }}>
              <span style={{ width: 36, height: 5, borderRadius: 3, background: "var(--tertiary-label)" }} />
            </div>
          )}
          {children}
        </div>
      </div>
    </SheetContext.Provider>,
    document.body,
  );
}

/** シートの上の見出しの帯(NavigationStack の inline のタイトルとツールバー) */
export function NavBar({ title, leading, trailing, onTitlePointer }: { title?: ReactNode; leading?: ReactNode; trailing?: ReactNode; onTitlePointer?: React.HTMLAttributes<HTMLDivElement> }) {
  return (
    <div style={{ position: "relative", display: "flex", alignItems: "center", minHeight: 56, padding: "6px 12px 0", flex: "none" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, zIndex: 1 }}>{leading}</div>
      <div {...onTitlePointer} style={{ position: "absolute", left: 80, right: 80, top: 6, bottom: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 17, fontWeight: 600, textAlign: "center" }}>
        {title}
      </div>
      <span style={{ flex: 1 }} />
      <div style={{ display: "flex", alignItems: "center", gap: 8, zIndex: 1 }}>{trailing}</div>
    </div>
  );
}

/** ツールバーの文字のボタン(「キャンセル」「保存」など) */
export function BarButton({ children, onClick, bold, disabled, color = "var(--accent)" }: { children: ReactNode; onClick: () => void; bold?: boolean; disabled?: boolean; color?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      style={{ fontSize: 17, fontWeight: bold ? 600 : 400, color: disabled ? "var(--tertiary-label)" : color, minHeight: 44, padding: "0 4px" }}>
      {children}
    </button>
  );
}
