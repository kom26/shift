import { useEffect, useRef, useState } from "react";
import { useSize } from "../common/hooks";
import { BarButton, NavBar, Sheet, useSheet } from "../common/Sheet";
import { AvatarPhoto } from "./avatarPhoto";

const maxScale = 6;
const clamp = (s: number) => Math.min(Math.max(s, 1), maxScale);

interface Pose {
  scale: number;
  /** 回転(ラジアン) */
  angle: number;
  x: number;
  y: number;
}

const initial: Pose = { scale: 1, angle: 0, x: 0, y: 0 };

/**
 * 写真を選んだあとに、アイコンにする範囲を合わせる(AvatarCropSheet)。ピンチで拡大・縮小、2 本指で回転、ドラッグで位置。
 * 円の内側がアイコンになる(切り取るのは、その円がぴったり入る正方形)。できたら avatar 文字列を返す
 */
export function AvatarCropSheet({ image, onClose, onDone }: { image: HTMLImageElement | null; onClose: () => void; onDone: (avatar: string) => void }) {
  return (
    <Sheet open={image !== null} onClose={onClose} background="var(--system-background)">
      {image && <Crop image={image} onDone={onDone} />}
    </Sheet>
  );
}

function Crop({ image, onDone }: { image: HTMLImageElement; onDone: (avatar: string) => void }) {
  const { close } = useSheet();
  const [areaRef, area] = useSize<HTMLDivElement>();
  const box = Math.max(200, Math.min(area.width - 32, area.height - 120, 380));
  const [pose, setPose] = useState<Pose>(initial);
  const [animating, setAnimating] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const start = useRef<{ pose: Pose; pts: { x: number; y: number }[] } | null>(null);
  /** 写真の短い辺が、ちょうど正方形に収まる倍率 */
  const fit = box / Math.max(1, Math.min(image.naturalWidth, image.naturalHeight));

  const begin = () => {
    start.current = { pose, pts: [...pointers.current.values()].slice(0, 2).map((p) => ({ ...p })) };
  };

  const onDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setAnimating(false);
    begin();
  };

  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !start.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = [...pointers.current.values()].slice(0, 2);
    const s = start.current;
    if (now.length === 1 && s.pts.length === 1) {
      setPose({ ...s.pose, x: s.pose.x + now[0].x - s.pts[0].x, y: s.pose.y + now[0].y - s.pts[0].y });
    } else if (now.length === 2 && s.pts.length === 2) {
      const d0 = Math.hypot(s.pts[1].x - s.pts[0].x, s.pts[1].y - s.pts[0].y) || 1;
      const d1 = Math.hypot(now[1].x - now[0].x, now[1].y - now[0].y);
      const a0 = Math.atan2(s.pts[1].y - s.pts[0].y, s.pts[1].x - s.pts[0].x);
      const a1 = Math.atan2(now[1].y - now[0].y, now[1].x - now[0].x);
      const m0 = { x: (s.pts[0].x + s.pts[1].x) / 2, y: (s.pts[0].y + s.pts[1].y) / 2 };
      const m1 = { x: (now[0].x + now[1].x) / 2, y: (now[0].y + now[1].y) / 2 };
      setPose({ scale: clamp(s.pose.scale * (d1 / d0)), angle: s.pose.angle + a1 - a0, x: s.pose.x + m1.x - m0.x, y: s.pose.y + m1.y - m0.y });
    }
  };

  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    begin();
  };

  // パソコンでは、ホイールで拡大・縮小する
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      setPose((p) => ({ ...p, scale: clamp(p.scale * Math.exp(-e.deltaY / 300)) }));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  /** 見えている範囲と同じ見た目で、AvatarPhoto.side 四方の画像に描く */
  const render = (): string | null => {
    const out = AvatarPhoto.side;
    const k = out / Math.max(1, box);
    const canvas = document.createElement("canvas");
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, out, out);
    ctx.translate(out / 2 + pose.x * k, out / 2 + pose.y * k);
    ctx.rotate(pose.angle);
    const s = fit * clamp(pose.scale) * k;
    ctx.scale(s, s);
    ctx.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2, image.naturalWidth, image.naturalHeight);
    return AvatarPhoto.encode(canvas);
  };

  const w = image.naturalWidth * fit;
  const h = image.naturalHeight * fit;
  return (
    <>
      <NavBar title="アイコンの範囲" leading={<BarButton onClick={close}>キャンセル</BarButton>}
        trailing={<BarButton bold onClick={() => {
          const encoded = render();
          if (encoded) onDone(encoded);
          close();
        }}>完了</BarButton>} />
      <div ref={areaRef} style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16 }}>
        <div ref={boxRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          style={{ position: "relative", width: box, height: box, overflow: "hidden", background: "#000", touchAction: "none", cursor: "grab" }}>
          <img src={image.src} alt="" draggable={false}
            style={{
              position: "absolute", left: (box - w) / 2, top: (box - h) / 2, width: w, height: h, maxWidth: "none", userSelect: "none", pointerEvents: "none",
              transform: `translate(${pose.x}px, ${pose.y}px) rotate(${pose.angle}rad) scale(${pose.scale})`,
              transition: animating ? "transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1)" : "none",
            }} />
          {/* 円の外を暗くして、アイコンになる範囲を見せる */}
          <div style={{ position: "absolute", inset: 0, borderRadius: "50%", boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.5)", border: "1.5px solid rgb(255 255 255 / 0.9)", pointerEvents: "none" }} />
        </div>
        <div style={{ fontSize: 12, color: "var(--secondary-label)", textAlign: "center", padding: "0 16px" }}>
          ピンチで拡大・縮小、2 本指で回転、ドラッグで位置を合わせます
        </div>
      </div>
      <div style={{ display: "flex", justifyContent: "center", padding: "8px 0 calc(8px + var(--safe-bottom))" }}>
        <BarButton onClick={() => {
          setAnimating(true);
          setPose(initial);
        }}>位置を戻す</BarButton>
      </div>
    </>
  );
}
