import qrcode from "qrcode-generator";

/** 文字から QR コードを作る(拡大してもにじまないよう、点を整数倍に大きくする)(QRCode) */
export const QRCode = {
  matrix(text: string): boolean[][] {
    const qr = qrcode(0, "M");
    qr.addData(text, "Byte");
    qr.make();
    const n = qr.getModuleCount();
    return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
  },

  /** 画像(canvas)にする。margin は保存用の白い余白(クワイエットゾーン) */
  canvas(text: string, scale = 10, margin = 0): HTMLCanvasElement {
    const m = QRCode.matrix(text);
    const size = m.length * scale + margin * 2;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = "#000";
    m.forEach((row, r) => row.forEach((dark, c) => { if (dark) ctx.fillRect(margin + c * scale, margin + r * scale, scale, scale); }));
    return canvas;
  },
};

