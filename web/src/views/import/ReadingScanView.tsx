import { useEffect, useRef, useState } from "react";
import { useSize } from "../common/hooks";
import { detectTextRegions, type Region } from "./textRegions";

/** 並べ方(縦横比を保って、横一列に並べる)。高さは、全部の画像が使える幅に収まる高さと、最大の高さの、小さいほう(ScanLayout) */
export const ScanLayout = {
  maxHeight: 260,
  gap: 10,
  size(aspects: number[], availableWidth: number): { height: number; widths: number[] } {
    const sum = Math.max(0.01, aspects.reduce((s, a) => s + a, 0));
    const height = Math.min(ScanLayout.maxHeight, (availableWidth - ScanLayout.gap * Math.max(0, aspects.length - 1)) / sum);
    return { height, widths: aspects.map((a) => a * height) };
  },
  /** 線の位置(0〜1)。往復して、出だしと終わりで、ゆっくり動く */
  beamPosition(t: number, index: number): number {
    const dur = 2.2 + 0.25 * (index % 3);
    const u = (t / dur + index * 0.23) % 2;
    const p = u < 1 ? u : 2 - u;
    return 0.5 - Math.cos(Math.PI * p) / 2;
  },
};

/**
 * 「読み取っています」の画面の、画像の部分(ReadingScanView)。アップロードした画像を横に並べて、光の線が上下に往復する。
 * 画像の中の文字は、線が通る一瞬、ぱっと光って、そのあとも、淡い枠として残る(認識した文字が、増えていく)
 */
export function ReadingScanView({ images }: { images: ImageBitmap[] }) {
  const [ref, size] = useSize<HTMLDivElement>();
  const aspects = images.map((b) => (b.height > 0 ? b.width / b.height : 1));
  const layout = ScanLayout.size(aspects, size.width || 1);
  const [regions, setRegions] = useState<Region[][]>([]);
  useEffect(() => {
    let alive = true;
    setRegions(images.map(() => []));
    // 文字の位置は、画像ごとに、端末の中で探す(読み取りの通信とは別。見つかった画像から、光り始める)
    void (async () => {
      for (let i = 0; i < images.length; i++) {
        const found = await detectTextRegions(images[i]);
        if (!alive) return;
        setRegions((r) => r.map((x, k) => (k === i ? found : x)));
      }
    })();
    return () => { alive = false; };
  }, [images]);
  return (
    <div ref={ref} aria-label="読み取り中の画像" role="img" style={{ height: ScanLayout.maxHeight, display: "flex", alignItems: "center", justifyContent: "center", gap: ScanLayout.gap, width: "100%" }}>
      {size.width > 0 && images.map((img, i) => (
        <Tile key={i} image={img} index={i} width={layout.widths[i]} height={layout.height} regions={regions[i] ?? []} />
      ))}
    </div>
  );
}

function Tile({ image, index, width, height, regions }: { image: ImageBitmap; index: number; width: number; height: number; regions: Region[] }) {
  const base = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const seen = useRef(new Set<number>());
  const regionsRef = useRef(regions);
  regionsRef.current = regions;
  const dpr = window.devicePixelRatio || 1;

  useEffect(() => {
    const c = base.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    g.drawImage(image, 0, 0, c.width, c.height);
  }, [image, width, height, dpr]);

  useEffect(() => {
    const c = overlay.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const accent = getComputedStyle(c).getPropertyValue("--accent").trim() || "#7a62d9";
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    const draw = () => {
      const w = c.width, h = c.height;
      g.clearRect(0, 0, w, h);
      // 動きを減らす設定: 線は動かさない。認識した文字を、淡い枠で出すだけ
      const beam = reduce ? null : ScanLayout.beamPosition(performance.now() / 1000, index);
      regionsRef.current.forEach((r, k) => {
        let opacity: number;
        if (beam !== null) {
          const dist = Math.abs(beam - (r.y + r.h / 2));
          if (dist < 0.03) seen.current.add(k);
          const d = dist / 0.055;
          const flash = d >= 1 ? 0 : Math.pow(1 - d, 1.6);
          opacity = Math.max(seen.current.has(k) ? 0.5 : 0, flash);
        } else opacity = 0.5;
        if (opacity <= 0.01) return;
        g.globalAlpha = 0.34 * opacity;
        g.fillStyle = accent;
        g.beginPath();
        g.roundRect(r.x * w, r.y * h, r.w * w, r.h * h, 2 * dpr);
        g.fill();
        g.globalAlpha = 0.55 * opacity;
        g.strokeStyle = accent;
        g.lineWidth = dpr;
        g.stroke();
      });
      g.globalAlpha = 1;
      if (beam !== null) {
        // 光の線。画像の幅いっぱいで、左右の端も、同じ濃さ。白っぽい光は、真ん中だけ。周りに、にじむ光
        const y = beam * h;
        const grad = g.createLinearGradient(0, y, w, y);
        grad.addColorStop(0, accent);
        grad.addColorStop(0.38, accent);
        grad.addColorStop(0.5, "rgb(255 255 255 / 0.6)");
        grad.addColorStop(0.62, accent);
        grad.addColorStop(1, accent);
        g.save();
        g.shadowColor = accent;
        g.shadowBlur = 18 * dpr;
        g.globalAlpha = 0.85;
        g.fillStyle = grad;
        g.fillRect(0, y - dpr, w, 2 * dpr);
        g.shadowBlur = 6 * dpr;
        g.fillRect(0, y - dpr, w, 2 * dpr);
        g.restore();
        frame = requestAnimationFrame(draw);
      }
    };
    draw();
    // 文字が見つかったら、動かない設定でも描き直す
    return () => cancelAnimationFrame(frame);
  }, [width, height, index, dpr, regions]);

  const l = 10, m = 5;
  return (
    <div style={{ position: "relative", width, height, borderRadius: 12, overflow: "hidden", flex: "none",
      boxShadow: "0 4px 9px rgb(0 0 0 / 0.14), inset 0 0 0 1px rgb(from var(--separator) r g b / calc(alpha * 0.6))" }}>
      <canvas ref={base} style={{ position: "absolute", inset: 0, width, height }} />
      <canvas ref={overlay} style={{ position: "absolute", inset: 0, width, height }} />
      {/* 四隅の、小さな角の枠 */}
      <svg width={width} height={height} style={{ position: "absolute", inset: 0, pointerEvents: "none" }} aria-hidden>
        {([[m, m, 1, 1], [width - m, m, -1, 1], [m, height - m, 1, -1], [width - m, height - m, -1, -1]] as const).map(([cx, cy, dx, dy], i) => (
          <path key={i} d={`M${cx + dx * l},${cy} L${cx},${cy} L${cx},${cy + dy * l}`} fill="none" stroke="var(--accent)" strokeOpacity={0.7} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </svg>
    </div>
  );
}
