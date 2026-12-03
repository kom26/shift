import { Circle, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

/** 選択肢の 1 行(ChoiceRow)。名前・カレンダーのマスの見え方・説明と、右のチェック。選んだ行は、うすい紫 */
export function ChoiceRow({ title, sub, on, onClick, children, last, leading }: { title: ReactNode; sub: string; on: boolean; onClick: () => void; children?: ReactNode; last?: boolean; leading?: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", textAlign: "left", padding: "10px 16px", position: "relative",
        background: on ? "rgb(from var(--accent) r g b / 0.07)" : "transparent" }}>
      {leading}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
        <span style={{ fontSize: 15, fontWeight: 700 }}>{title}</span>
        {children}
        <span style={{ fontSize: 11, color: "var(--secondary-label)" }}>{sub}</span>
      </div>
      {on ? <CircleCheck size={24} color="#fff" fill="var(--accent)" style={{ flex: "none" }} /> : <Circle size={24} color="rgb(from var(--secondary-label) r g b / 0.5)" style={{ flex: "none" }} />}
      {!last && <span style={{ position: "absolute", left: 16, right: 0, bottom: 0, height: 0.5, background: "var(--separator)" }} />}
    </button>
  );
}
