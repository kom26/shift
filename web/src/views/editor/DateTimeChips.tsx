import { useRef } from "react";
import { Rules } from "../../core/rules";

/**
 * 日付のチップ(iOS の DatePicker の compact)。押すと、端末の日付の選択を開く。
 * 見た目は iOS と同じ灰色の角丸に「2026年12月17日」
 */
export function DateChip({ value, onChange, min, max }: { value: string; onChange: (ds: string) => void; min?: string; max?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const p = Rules.ymd(value);
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button type="button" onClick={() => { try { ref.current?.showPicker(); } catch { ref.current?.focus(); } }}
        style={{ fontSize: 17, padding: "6px 11px", borderRadius: 8, background: "var(--tertiary-system-fill)", color: "var(--label)", whiteSpace: "nowrap" }}>
        {p.year}年{p.month}月{p.day}日
      </button>
      <input ref={ref} type="date" value={value} min={min} max={max} aria-label="日付"
        onChange={(e) => {
          let v = e.target.value;
          if (!v) return;
          if (min && v < min) v = min;
          if (max && v > max) v = max;
          onChange(v);
        }}
        style={{ position: "absolute", inset: 0, opacity: 0, pointerEvents: "none" }} />
    </span>
  );
}

/** 時刻のチップ。開いているときは紫 */
export function TimeChip({ text, open, onClick, dim = false }: { text: string; open: boolean; onClick: () => void; dim?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      style={{ fontSize: 17, fontVariantNumeric: "tabular-nums", padding: "6px 12px", borderRadius: 8, background: open ? "var(--accent)" : "var(--secondary-system-fill)", color: open ? "var(--on-accent)" : dim ? "var(--secondary-label)" : "var(--label)", minWidth: 70 }}>
      {text}
    </button>
  );
}
