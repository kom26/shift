import { CalendarPlus, Flag, Images, Plus } from "lucide-react";

/**
 * 右上の ⊕ の下に出るメニュー(RootView の addMenu)。うしろを暗くして、右上のボタン(×になったもの)だけ明るいまま重ねる。
 */
export function AddMenu({ title, onClose, onAddEvent, onAddTask, onImport }: { title: string; onClose: () => void; onAddEvent: () => void; onAddTask: () => void; onImport: () => void }) {
  const row = (icon: React.ReactNode, text: string, onClick: () => void) => (
    <button type="button" onClick={onClick} style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minHeight: 48, padding: "0 14px" }}>
      <span style={{ width: 24, display: "flex", justifyContent: "center", color: "var(--accent)" }}>{icon}</span>
      <span style={{ fontSize: 15 }}>{text}</span>
    </button>
  );
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 90 }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgb(0 0 0 / 0.38)" }} />
      <button type="button" aria-label="閉じる" onClick={onClose}
        style={{ position: "absolute", top: "calc(var(--safe-top) + 8px)", right: 12, width: 36, height: 36, borderRadius: "50%", background: "var(--accent)", color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Plus size={20} strokeWidth={3} style={{ transform: "rotate(45deg)" }} />
      </button>
      <div style={{ position: "absolute", top: "calc(var(--safe-top) + 48px)", right: 12, width: 230, borderRadius: 14, background: "var(--tertiary-system-background)", boxShadow: "0 8px 14px rgb(0 0 0 / 0.35)", overflow: "hidden" }}>
        {row(<CalendarPlus size={20} />, title, onAddEvent)}
        <div style={{ height: 0.5, background: "var(--separator)" }} />
        {row(<Flag size={19} />, "開始・締切予定追加", onAddTask)}
        <div style={{ height: 0.5, background: "var(--separator)" }} />
        {row(<Images size={20} />, "AIで画像から追加", onImport)}
      </div>
    </div>
  );
}
