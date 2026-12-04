import { ChevronRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { defaultColors } from "../../core/shiftEvent";

import { useBarFont } from "../appFont";
import { useCalendarEnv } from "../calendar/calendarEnv";
import { TaskTagBar } from "../calendar/EventBar";
import { ColorDot } from "../common/icons";
import { NavBar, BarButton, Sheet } from "../common/Sheet";
import { eventBackground, eventText, hexToRgb } from "../theme";

/** 色の候補の並び(ColorRow)。最近の色をタップすると、右にゴミ箱を出す */
export function ColorRow({ color, onChange, recent, onDeleteRecent, iconPreview, taskLook = false }: {
  color: string; onChange: (c: string) => void; recent: string[]; onDeleteRecent?: (c: string) => void;
  /** アイコンの色を選ぶときの、そのアイコン(カスタム色の下のプレビューが、アイコンになる) */
  iconPreview?: React.ReactNode;
  /** 開始・締切の色を選ぶとき(カスタム色の下のプレビューが、矢印形のタグになる) */
  taskLook?: boolean;
}) {
  const [trashColor, setTrashColor] = useState<string | null>(null);
  const swatches = (list: string[], isRecent = false) => (
    <div style={{ display: "flex", gap: 10, overflowX: "auto", padding: 5, scrollbarWidth: "none" }}>
      {list.map((c) => (
        <button key={c} type="button" aria-label={c}
          onClick={() => { onChange(c); setTrashColor(isRecent ? c : null); }}
          style={{ width: 24, height: 24, display: "flex", borderRadius: "50%", flex: "none", outline: color === c ? "2px solid var(--label)" : "none", outlineOffset: 3 }}>
          <ColorDot hex={c} size={24} />
        </button>
      ))}
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, padding: "8px 0", width: "100%" }}>
      {swatches(defaultColors)}
      {recent.length > 0 && (
        <div style={{ display: "flex", alignItems: "center" }}>
          <span style={{ fontSize: 11, color: "var(--secondary-label)", flex: "none" }}>最近</span>
          <div style={{ flex: 1, minWidth: 0 }}>{swatches(recent, true)}</div>
          {trashColor && recent.includes(trashColor) && (
            <button type="button" aria-label="この色を削除" onClick={() => { onDeleteRecent?.(trashColor); setTrashColor(null); }} style={{ padding: 6, color: "var(--delta-down)", flex: "none" }}>
              <Trash2 size={17} />
            </button>
          )}
        </div>
      )}
      <CustomColorButton color={color} onChange={onChange} iconPreview={iconPreview} taskLook={taskLook} />
    </div>
  );
}

/** 「カスタム色」の行。タップすると、色のグリッドの画面が開く */
export function CustomColorButton({ color, onChange, iconPreview, taskLook }: { color: string; onChange: (c: string) => void; iconPreview?: React.ReactNode; taskLook: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
        <span style={{ flex: 1, textAlign: "left", fontSize: 17 }}>カスタム色</span>
        <ColorDot hex={color} size={22} />
        <ChevronRight size={16} strokeWidth={2.5} color="var(--tertiary-label)" />
      </button>
      <ColorGridSheet open={open} onClose={() => setOpen(false)} color={color} onPick={onChange} iconPreview={iconPreview} taskLook={taskLook} />
    </>
  );
}

/** HSB(0〜1)→ "#rrggbb"(Color(hue:saturation:brightness:).toHex()) */
function hsbHex(h: number, s: number, b: number): string {
  const i = Math.floor(h * 6), f = h * 6 - i;
  const p = b * (1 - s), q = b * (1 - f * s), t = b * (1 - (1 - f) * s);
  const [r, g, bl] = [[b, t, p], [q, b, p], [p, b, t], [p, q, b], [t, p, b], [b, p, q]][((i % 6) + 6) % 6];
  const hx = (x: number) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, "0");
  return "#" + hx(r) + hx(g) + hx(bl);
}

const columns = 12;

/** 1 行目は白から黒まで、残りの 9 行は 12 色の色相を、濃い色から薄い色へ(明度を等間隔に) */
export const colorCells: string[] = (() => {
  const list: string[] = [];
  for (let i = 0; i < columns; i++) list.push(hsbHex(0, 0, 1 - i / (columns - 1)));
  const hues = [200, 218, 252, 282, 328, 4, 22, 38, 48, 60, 72, 110];
  // 彩度 74% で固定して、明度を 38% から 90% まで等間隔に上げる(HSL。少しやわらかいパステル寄り)
  for (let row = 0; row < 9; row++) {
    const lightness = 0.38 + 0.065 * row;
    const brightness = lightness + 0.74 * Math.min(lightness, 1 - lightness);
    const saturation = brightness === 0 ? 0 : 2 * (1 - lightness / brightness);
    for (const h of hues) list.push(hsbHex(h / 360, saturation, brightness));
  }
  return list;
})();

/**
 * カスタム色を選ぶ(ColorGridSheet)。グリッドの 1 色を押して選び、下の「確定」で決める。
 * 左上のキャンセルや、画面を下げて閉じたときは、色は変わらない
 */
function ColorGridSheet({ open, onClose, color, onPick, iconPreview, taskLook }: { open: boolean; onClose: () => void; color: string; onPick: (c: string) => void; iconPreview?: React.ReactNode; taskLook: boolean }) {
  const [picked, setPicked] = useState(color);
  const env = useCalendarEnv();
  const { family } = useBarFont();
  const [r, g, b] = hexToRgb(picked);
  // 「選択中」の文字は、選んだ色の上で読める色(明るい色なら濃く、暗い色なら白)
  const pickedText = (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6 ? "rgb(0 0 0 / 0.7)" : "#fff";
  return (
    <Sheet open={open} onClose={onClose} detents={["large"]} background="var(--system-background)">
      <NavBar title="カスタム色" leading={<BarButton onClick={onClose}>キャンセル</BarButton>} />
      <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "grid", gridTemplateColumns: `repeat(${columns}, 1fr)`, borderRadius: 14, overflow: "hidden" }}>
          {colorCells.map((hex) => (
            <button key={hex} type="button" aria-label={hex} onClick={() => setPicked(hex)}
              style={{ aspectRatio: "1", background: hex, boxShadow: hex === picked ? "inset 0 0 0 3px #fff, inset 0 0 0 4px rgb(0 0 0 / 0.5)" : "none" }} />
          ))}
        </div>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          <div style={{ width: 52, height: 52, borderRadius: 14, background: picked, border: "1px solid var(--separator)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 600, color: pickedText, flex: "none" }}>選択中</div>
          <div style={{ flex: 1, minWidth: 0, height: 52, display: "flex", alignItems: "center", position: "relative" }}>
            {iconPreview ? (
              <div style={{ width: "100%", display: "flex", justifyContent: "center", color: picked }}>
                <span style={{ width: 44, height: 44, flex: "none", borderRadius: 12, background: `rgb(${r} ${g} ${b} / 0.2)`, display: "flex", alignItems: "center", justifyContent: "center" }}>{iconPreview}</span>
              </div>
            ) : taskLook ? (
              // 開始(右向きの白抜き)と締切(左向きの塗り)を、点線でつないだ、3日以上の見え方
              <div style={{ display: "flex", alignItems: "center", width: "100%" }}>
                <TaskTagBar title="開始" color={picked} isStart height={24} width={58} fontSize={12} />
                <span style={{ flex: 1, margin: "0 4px", borderTop: `1.5px dotted ${picked}` }} />
                <TaskTagBar title="締切" color={picked} isStart={false} height={24} width={58} fontSize={12} />
              </div>
            ) : (
              <div style={{ width: "100%", minHeight: 30, borderRadius: 6, padding: "0 10px", display: "flex", alignItems: "center", fontFamily: family, fontWeight: 700, fontSize: 13, color: eventText(picked, env.scheme), background: eventBackground(picked), border: "1px solid var(--separator)" }}>
                22:00-06:30
              </div>
            )}
            <span style={{ position: "absolute", left: 0, right: 0, bottom: iconPreview ? -10 : taskLook ? 0 : -3, textAlign: "center", fontSize: 10, color: "var(--secondary-label)", transform: "translateY(100%)" }}>
              {iconPreview ? "アイコンの見た目" : "バーの見え方"}
            </span>
          </div>
          <button type="button" onClick={() => { onPick(picked); onClose(); }}
            style={{ height: 52, padding: "0 22px", borderRadius: 14, background: "var(--accent)", color: "var(--on-accent)", fontSize: 16, fontWeight: 700, flex: "none" }}>
            確定
          </button>
        </div>
      </div>
    </Sheet>
  );
}
