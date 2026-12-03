/**
 * アバターの色・頭文字(AvatarStyle.swift)。
 * avatar の書き方: 空 = 名前の頭文字 / "bg:#rrggbb" = 頭文字の背景色を指定 / "img:" + base64(JPEG) = 写真 / それ以外 = 絵文字
 */
export const AvatarStyle = {
  palette: ["#6a8cf0", "#e0707a", "#4fae8a", "#d9993d", "#a36ad9", "#4aa3c7", "#c9688f", "#7d8a3a"],
  backgroundPrefix: "bg:",
  photoPrefix: "img:",

  customBackground(avatar: string): string | null {
    return avatar.startsWith(AvatarStyle.backgroundPrefix) ? avatar.slice(AvatarStyle.backgroundPrefix.length) : null;
  },

  /** uid から色を決める(同じ人はいつも同じ色)。端末や起動ごとに変わらない計算にする */
  color(uid: string): string {
    let sum = 0;
    for (const ch of uid) sum = (sum * 31 + ch.codePointAt(0)!) & 0xffff;
    return AvatarStyle.palette[sum % AvatarStyle.palette.length];
  },

  initial(name: string): string {
    const t = name.trim();
    return t ? [...t][0] : "?";
  },

  /** 写真のアバターなら、画像の URL(data:)。そうでなければ null */
  photo(avatar: string): string | null {
    if (!avatar.startsWith(AvatarStyle.photoPrefix)) return null;
    const body = avatar.slice(AvatarStyle.photoPrefix.length);
    return /^[A-Za-z0-9+/]+={0,2}$/.test(body) ? "data:image/jpeg;base64," + body : null;
  },
};
