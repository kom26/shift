import type { CSSProperties } from "react";
import { anniversaryIconAsset, type AnniversaryIcon as Icon } from "../../core/anniversary";
import { LayoutMath } from "../../core/layoutMath";
import { eventFill } from "../theme";

/** 1 色で塗る画像(iOS の .renderingMode(.template))。SVG の形を、color の色で塗る */
export function TemplateImage({ src, color, size, style, label }: { src: string; color: string; size: number; style?: CSSProperties; label?: string }) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{
        display: "inline-block", width: size, height: size, flex: "none", backgroundColor: color,
        WebkitMask: `url(${src}) center / contain no-repeat`, mask: `url(${src}) center / contain no-repeat`, ...style,
      }}
    />
  );
}

export function AnniversaryIcon({ icon, color, size = 16, label }: { icon: Icon; color: string; size?: number; label?: string }) {
  return <TemplateImage src={`/images/${anniversaryIconAsset[icon]}.svg`} color={color} size={size} label={label} />;
}

/** 給料日のコイン。小さいので、押せない見た目だけのアイコン(タップは日付セルに通る) */
export function PaydayCoin() {
  return (
    <span style={{ width: 14, height: LayoutMath.numH, display: "inline-flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
      <TemplateImage src="/images/CoinStack.svg" color="rgb(242 179 26)" size={LayoutMath.slotIconSize} label="給料日" />
    </span>
  );
}

/** 予定バーと同じ塗り(色の薄塗り)で描く色の丸 */
export function ColorDot({ hex, size = 10 }: { hex: string; size?: number }) {
  return (
    <span
      style={{
        display: "inline-block", verticalAlign: "middle", width: size, height: size, borderRadius: "50%", flex: "none",
        background: `linear-gradient(${eventFill(hex)}, ${eventFill(hex)}), var(--system-background)`,
      }}
    />
  );
}
