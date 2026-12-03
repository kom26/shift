import { Briefcase, CalendarDays, Check, ListChecks, Settings, Tag, UserPlus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/** 左上のメニューから開く(RootView の drawer)。カレンダーの切り替えと、職場・設定への入り口 */
export function Drawer({ open, onClose, rows }: { open: boolean; onClose: (then?: () => void) => void; rows: ReactNode }) {
  const [shown, setShown] = useState(false);
  const start = useRef<number | null>(null);
  useEffect(() => {
    if (open) requestAnimationFrame(() => setShown(true));
    else setShown(false);
  }, [open]);
  if (!open) return null;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 80 }}>
      <div onClick={() => onClose()} style={{ position: "absolute", inset: 0, background: "rgb(0 0 0 / 0.3)", opacity: shown ? 1 : 0, transition: "opacity 250ms" }} />
      <nav
        onPointerDown={(e) => (start.current = e.clientX)}
        onPointerUp={(e) => { if (start.current !== null && e.clientX - start.current < -40) onClose(); start.current = null; }}
        style={{
          position: "absolute", top: 0, bottom: 0, left: 0, width: 280, padding: "calc(var(--safe-top) + 12px) 8px var(--safe-bottom)",
          background: "var(--system-background)", boxShadow: "4px 0 10px rgb(0 0 0 / 0.2)", display: "flex", flexDirection: "column", gap: 4,
          transform: `translateX(${shown ? 0 : -100}%)`, transition: "transform 250ms cubic-bezier(0.2, 0.9, 0.3, 1)", overflowY: "auto",
        }}
      >
        <span style={{ fontSize: 12, fontWeight: 600, color: "var(--secondary-label)", padding: "0 12px" }}>カレンダー</span>
        {rows}
      </nav>
    </div>
  );
}

/** ドロワーの 1 行(drawerRow) */
export function DrawerRow({ title, icon, caption, selected, onClick }: { title: string; icon: ReactNode; caption?: string; selected?: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 44, padding: "0 12px", borderRadius: 10, textAlign: "left", color: selected ? "var(--accent)" : "var(--label)", background: selected ? "var(--accent-soft)" : "transparent" }}>
      <span style={{ width: 24, display: "flex", justifyContent: "center", flex: "none" }}>{icon}</span>
      {/* 状態(参加待ち・承認待ち)は、名前の下の小さな文字で出す */}
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
        <span style={{ fontSize: 16, fontWeight: selected ? 600 : 400, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{title}</span>
        {caption && <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>{caption}</span>}
      </span>
      {selected && <Check size={18} />}
    </button>
  );
}

export const drawerIcons = {
  calendar: <CalendarDays size={22} />,
  briefcase: <Briefcase size={21} />,
  tag: <Tag size={21} />,
  checklist: <ListChecks size={21} />,
  settings: <Settings size={21} />,
  signup: <UserPlus size={21} />,
};

export function DrawerDivider() {
  return <div style={{ height: 0.5, background: "var(--separator)", margin: "8px 0" }} />;
}
