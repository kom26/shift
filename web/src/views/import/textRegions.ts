/** 0〜1 の割合の四角(左上が原点) */
export interface Region {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface DetectedText {
  boundingBox: DOMRectReadOnly;
}

/**
 * 画像の中の、文字らしい場所を、端末の中で探す(TextRegions。通信は使わない)。
 * iOS の Vision の代わり。ブラウザに文字の検出(TextDetector)があれば使い、なければ、明るさの差が細かく続く場所を文字とみなす
 */
export async function detectTextRegions(image: ImageBitmap): Promise<Region[]> {
  const Detector = (window as unknown as { TextDetector?: new () => { detect(i: ImageBitmap): Promise<DetectedText[]> } }).TextDetector;
  if (Detector) {
    try {
      const found = await new Detector().detect(image);
      return found.map((t) => ({ x: t.boundingBox.x / image.width, y: t.boundingBox.y / image.height, w: t.boundingBox.width / image.width, h: t.boundingBox.height / image.height }))
        .filter((r) => r.w > 0.015 && r.h > 0.004).slice(0, 200);
    } catch {
      // 下の見積もりにする
    }
  }
  return estimateRegions(image);
}

/** 明るさの差(横方向)が多いマスを文字とみなし、横に並んだマスを 1 つの四角にまとめる */
function estimateRegions(image: ImageBitmap): Region[] {
  const W = 180;
  const H = Math.max(1, Math.round((image.height / image.width) * W));
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  if (!g) return [];
  g.drawImage(image, 0, 0, W, H);
  const px = g.getImageData(0, 0, W, H).data;
  const lum = (x: number, y: number) => {
    const i = (y * W + x) * 4;
    return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
  };
  const cell = 3;
  const cols = Math.floor(W / cell), rows = Math.floor(H / cell);
  const on: boolean[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < cols; c++) {
      let edges = 0;
      for (let y = r * cell; y < (r + 1) * cell; y++) {
        for (let x = c * cell; x < (c + 1) * cell - 1; x++) if (Math.abs(lum(x, y) - lum(x + 1, y)) > 48) edges++;
      }
      row.push(edges >= 2);
    }
    on.push(row);
  }
  const out: Region[] = [];
  for (let r = 0; r < rows && out.length < 200; r++) {
    let c = 0;
    while (c < cols) {
      if (!on[r][c]) {
        c++;
        continue;
      }
      // 1 マスの切れ目までは、同じ文字のかたまりとみなす
      let end = c;
      while (end + 1 < cols && (on[r][end + 1] || (end + 2 < cols && on[r][end + 2]))) end++;
      const w = (end - c + 1) * cell;
      if (w / W > 0.015) out.push({ x: (c * cell) / W, y: (r * cell) / H, w: w / W, h: cell / H });
      c = end + 1;
    }
  }
  return mergeRows(out).slice(0, 200);
}

/** 上下に重なって続く四角を、1 行の文字としてまとめる */
function mergeRows(list: Region[]): Region[] {
  const out: Region[] = [];
  for (const r of list) {
    const prev = out.find((o) => Math.abs(o.y + o.h - r.y) < 0.002 && r.x < o.x + o.w && o.x < r.x + r.w && o.h < 0.04);
    if (prev) {
      const x = Math.min(prev.x, r.x), right = Math.max(prev.x + prev.w, r.x + r.w);
      prev.x = x;
      prev.w = right - x;
      prev.h = r.y + r.h - prev.y;
    } else out.push({ ...r });
  }
  return out.filter((r) => r.h > 0.004);
}
