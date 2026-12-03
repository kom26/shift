import type { Rect } from "../state/drag";

/** 予定をドラッグして日付で離したときの、移動・コピーの選択 */
export interface DropChoice {
  eventId: string;
  date: string;
  /** 移動先のセルの枠(画面全体の座標) */
  rect: Rect;
}

/** 予定を日付に離したときの「移動 / コピー」。移動先のセルの下に小さく出す(外をタップすると閉じる) */
export function DropChoiceMenu({ choice, onMove, onCopy, onCancel }: { choice: DropChoice; onMove: () => void; onCopy: () => void; onCancel: () => void }) {
  const w = 148, h = 40;
  const vw = window.innerWidth, vh = window.innerHeight;
  const cell = choice.rect;
  const midX = cell.x + cell.width / 2;
  const x = Math.min(Math.max(midX, w / 2 + 8), vw - w / 2 - 8);
  const below = cell.y + cell.height + 6 + h / 2;
  // 下に入らなければ、セルの上に
  const y = below + h / 2 + 8 <= vh ? below : Math.max(h / 2 + 8, cell.y - 6 - h / 2);
  return (
    <div onClick={onCancel} style={{ position: "fixed", inset: 0, zIndex: 900 }}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          position: "absolute", left: x - w / 2, top: y - h / 2, width: w, height: h, display: "flex", alignItems: "center",
          borderRadius: 12, background: "rgb(from var(--secondary-system-background) r g b / 0.92)", backdropFilter: "blur(20px)",
          boxShadow: "0 2px 8px rgb(0 0 0 / 0.18)", fontSize: 15, fontWeight: 600, color: "var(--accent)",
        }}
      >
        <button type="button" onClick={onMove} style={{ flex: 1, height: h, color: "inherit", fontWeight: 600 }}>移動</button>
        <span style={{ width: 0.5, height: 20, background: "var(--separator)" }} />
        <button type="button" onClick={onCopy} style={{ flex: 1, height: h, color: "inherit", fontWeight: 600 }}>コピー</button>
      </div>
    </div>
  );
}
