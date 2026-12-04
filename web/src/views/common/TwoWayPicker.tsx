import { haptic } from "../../platform/haptics";

/**
 * 2択の切り替え(TwoWayPicker.swift)。左右は、長いほうの文字に合わせた同じ幅(iOS の分割ボタンと同じ。選んだ側の板と、文字の位置をそろえる)。見た目は iOS の分割ボタン(セグメント)で、どこをタップしても、もう一方に切り替わる
 */
export function TwoWayPicker<V>({ title, selection, onChange, first, second, disabled, width }: {
  title: string; selection: V; onChange: (v: V) => void; first: [string, V]; second: [string, V]; disabled?: boolean; width?: number;
}) {
  const onFirst = selection === first[1];
  const flip = () => {
    if (disabled) return;
    onChange(onFirst ? second[1] : first[1]);
    haptic("selection");
  };
  return (
    <button
      type="button"
      role="switch"
      aria-label={title}
      aria-checked={!onFirst}
      aria-valuetext={onFirst ? first[0] : second[0]}
      onClick={flip}
      disabled={disabled}
      style={{
        position: "relative", display: "inline-grid", gridTemplateColumns: "1fr 1fr", width: width ?? "auto", height: 32, padding: 2, borderRadius: 9,
        background: "var(--tertiary-system-fill)", opacity: disabled ? 0.45 : 1, flex: "none",
      }}
    >
      <span
        aria-hidden
        style={{
          position: "absolute", top: 2, bottom: 2, width: "calc(50% - 2px)", left: onFirst ? 2 : "50%", borderRadius: 7,
          background: "var(--segment-thumb)", boxShadow: "0 3px 8px rgb(0 0 0 / 0.12), 0 3px 1px rgb(0 0 0 / 0.04)",
          transition: "left 200ms ease",
        }}
      />
      {[first, second].map(([label], i) => (
        <span key={i} style={{ position: "relative", minWidth: 0, display: "flex", alignItems: "center", justifyContent: "center", padding: "0 10px", fontSize: 13, fontWeight: (i === 0) === onFirst ? 600 : 400, whiteSpace: "nowrap" }}>
          {label}
        </span>
      ))}
    </button>
  );
}
