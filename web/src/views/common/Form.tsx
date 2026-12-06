import { ChevronRight } from "lucide-react";
import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { haptic } from "../../platform/haptics";
import { useKeyboardInset } from "./keyboard";

/** iOS の Form(.insetGrouped)。グループ分けした一覧 */
export function Form({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  // キーボードが出ている間は、その高さだけ下をあけて、下の行もキーボードの上までスクロールできるようにする
  const keyboard = useKeyboardInset();
  return (
    <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: `0 16px ${24 + keyboard}px`, WebkitOverflowScrolling: "touch", ...style }}>
      {children}
    </div>
  );
}

export function Section({ header, footer, children }: { header?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section style={{ marginTop: 24 }}>
      {header && <div style={{ fontSize: 13, color: "var(--secondary-label)", padding: "0 16px 6px", textTransform: "none" }}>{header}</div>}
      <div style={{ background: "var(--secondary-system-grouped-background)", borderRadius: 10, overflow: "hidden" }}>{children}</div>
      {footer && <div style={{ fontSize: 13, color: "var(--secondary-label)", padding: "6px 16px 0", lineHeight: 1.4 }}>{footer}</div>}
    </section>
  );
}

/** 1 行。区切り線は、左に 16px あけて引く(最後の行は引かない) */
export function Row({ children, onClick, style, disabled, chevron, last }: { children: ReactNode; onClick?: () => void; style?: CSSProperties; disabled?: boolean; chevron?: boolean; last?: boolean }) {
  const content = (
    <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 44, padding: "6px 16px", fontSize: 17, opacity: disabled ? 0.45 : 1, ...style }}>
      {children}
      {chevron && <ChevronRight size={16} strokeWidth={2.5} color="var(--tertiary-label)" style={{ flex: "none" }} />}
    </div>
  );
  return (
    <div className="form-row" style={{ position: "relative" }}>
      {onClick ? (
        <button type="button" onClick={onClick} disabled={disabled} style={{ display: "block", width: "100%", textAlign: "left" }}>
          {content}
        </button>
      ) : content}
      {!last && <div className="form-sep" style={{ position: "absolute", left: 16, right: 0, bottom: 0, height: 0.5, background: "var(--separator)" }} />}
    </div>
  );
}

/** iOS のスイッチ(Toggle) */
export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled}
      onClick={() => {
        onChange(!checked);
        haptic("light");
      }}
      style={{ width: 51, height: 31, borderRadius: 16, flex: "none", position: "relative", background: checked ? "var(--system-green)" : "var(--secondary-system-fill)", transition: "background 200ms", opacity: disabled ? 0.45 : 1 }}
    >
      <span style={{ position: "absolute", top: 2, left: checked ? 22 : 2, width: 27, height: 27, borderRadius: "50%", background: "#fff", boxShadow: "0 3px 8px rgb(0 0 0 / 0.15), 0 3px 1px rgb(0 0 0 / 0.06)", transition: "left 200ms" }} />
    </button>
  );
}

/** 「名前 ……… スイッチ」の行 */
export function ToggleRow({ label, checked, onChange, last, disabled, sub }: { label: ReactNode; checked: boolean; onChange: (v: boolean) => void; last?: boolean; disabled?: boolean; sub?: ReactNode }) {
  return (
    <Row last={last}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div>{label}</div>
        {sub && <div style={{ fontSize: 12, color: "var(--secondary-label)" }}>{sub}</div>}
      </div>
      <Switch checked={checked} onChange={onChange} disabled={disabled} label={typeof label === "string" ? label : undefined} />
    </Row>
  );
}

/** 左にスワイプして出す「削除」(swipeActions)。全部スワイプしても消さない(allowsFullSwipe: false) */
export function SwipeRow({ children, onDelete, enabled = true }: { children: ReactNode; onDelete: () => void; enabled?: boolean }) {
  const width = 80;
  const [x, setX] = useState(0);
  const g = useRef<{ x: number; y: number; base: number; active: boolean; dead: boolean } | null>(null);
  if (!enabled) return <>{children}</>;
  return (
    <div style={{ position: "relative", overflow: "hidden", background: "inherit" }}>
      {/* 閉じているときは出さない(下の行の背景が透けるブラウザで、削除ボタンが見えてしまうため) */}
      {(x < 0 || g.current?.active) && <button
        type="button"
        onClick={() => {
          setX(0);
          onDelete();
        }}
        style={{ position: "absolute", top: 0, bottom: 0, right: 0, width: Math.max(width, -x), background: "#e2706a", color: "#fff", fontSize: 15, fontWeight: 600 }}
      >
        削除
      </button>}
      <div
        onPointerDown={(e) => (g.current = { x: e.clientX, y: e.clientY, base: x, active: false, dead: false })}
        onPointerMove={(e) => {
          const s = g.current;
          if (!s || s.dead) return;
          const dx = e.clientX - s.x, dy = e.clientY - s.y;
          if (!s.active) {
            if (Math.abs(dy) > 8 && Math.abs(dy) > Math.abs(dx)) {
              s.dead = true;
              return;
            }
            if (Math.abs(dx) < 10) return;
            s.active = true;
          }
          setX(Math.min(0, Math.max(-width * 1.3, s.base + dx)));
        }}
        onPointerUp={() => {
          const s = g.current;
          g.current = null;
          if (s?.active) setX((v) => (v < -width / 2 ? -width : 0));
        }}
        onPointerCancel={() => {
          g.current = null;
          setX(0);
        }}
        onClickCapture={(e) => {
          if (x !== 0) {
            e.stopPropagation();
            setX(0);
          }
        }}
        style={{ transform: `translateX(${x}px)`, transition: g.current?.active ? "none" : "transform 200ms", background: "inherit", position: "relative", touchAction: "pan-y" }}
      >
        {children}
      </div>
    </div>
  );
}

/** メニューで選ぶ行(Picker の .menu)。右に選んでいる値を出し、押すと端末の選択を開く */
export function MenuPickerRow<V extends string | number | boolean>({ label, value, options, onChange, last }: {
  label: ReactNode; value: V; options: [string, V][]; onChange: (v: V) => void; last?: boolean;
}) {
  const index = options.findIndex(([, v]) => v === value);
  return (
    <Row last={last}>
      <span style={{ flex: 1 }}>{label}</span>
      <span style={{ position: "relative", color: "var(--secondary-label)", display: "inline-flex", alignItems: "center", gap: 4 }}>
        {options[index]?.[0] ?? ""}
        <span aria-hidden style={{ fontSize: 11 }}>⌃⌄</span>
        <select aria-label={typeof label === "string" ? label : undefined} value={index} onChange={(e) => onChange(options[Number(e.target.value)][1])}
          style={{ position: "absolute", inset: 0, opacity: 0 }}>
          {options.map(([t], i) => <option key={i} value={i}>{t}</option>)}
        </select>
      </span>
    </Row>
  );
}

/** 金額 1 行(ラベル、右寄せの数字、単位)(MoneyRow) */
export function MoneyRow({ label, text, onChange, unit = "円", last }: { label: ReactNode; text: string; onChange: (v: string) => void; unit?: string; last?: boolean }) {
  return (
    <Row last={last}>
      <span style={{ flex: 1 }}>{label}</span>
      <input inputMode="numeric" value={text} placeholder="0" onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 7))}
        style={{ width: 100, textAlign: "right", border: "none", outline: "none", background: "transparent", fontSize: 17, fontVariantNumeric: "tabular-nums" }} />
      <span style={{ color: "var(--secondary-label)" }}>{unit}</span>
    </Row>
  );
}
