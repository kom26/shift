/**
 * 写真のアバター(AvatarPhoto)。正方形に切り取って小さくし、文字列("img:" + base64 の JPEG)にして
 * avatar 欄に入れる。iPhone と同じ形なので、どちらで選んだ写真も、両方で見える
 */
export const AvatarPhoto = {
  prefix: "img:",
  /** 取り込む一辺(px) */
  side: 168,

  isPhoto(avatar: string): boolean {
    return avatar.startsWith(AvatarPhoto.prefix);
  },

  /** 範囲を合わせて描いた正方形の canvas から、avatar 文字列を作る */
  encode(square: HTMLCanvasElement): string | null {
    const url = square.toDataURL("image/jpeg", 0.75);
    const i = url.indexOf("base64,");
    return i < 0 ? null : AvatarPhoto.prefix + url.slice(i + 7);
  },
};

/** 選んだ画像ファイルを読む(向きは、写真の情報に合わせてブラウザが直す) */
export function loadImageFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) resolve(img);
      else reject(new Error("empty"));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("decode"));
    };
    img.src = url;
  });
}

/** 写真を 1 枚選ぶ(PhotosPicker の代わり)。選ばなかったら null */
export function pickImageFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    let done = false;
    input.onchange = () => {
      done = true;
      resolve(input.files?.[0] ?? null);
    };
    // 選ばずに閉じたとき(フォーカスが戻ったあとも選ばれていなければ)
    window.addEventListener("focus", () => setTimeout(() => { if (!done) resolve(null); }, 800), { once: true });
    input.click();
  });
}
