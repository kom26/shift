import type { Scheme } from "./theme";

/** カレンダーの背景色。ライトとダークで別の色を持つ(CalendarBackground.swift) */
export interface BackgroundOption {
  key: string;
  name: string;
  light: string;
  dark: string;
}

/** 自分のカレンダーの背景(共有カレンダーは、共有カレンダーごとに別で持つ) */
export const personalBackgroundKey = "calendarBackground";

export const backgroundOptions: BackgroundOption[] = [
  { key: "", name: "標準", light: "#ffffff", dark: "#1c1c1e" },
  { key: "cream", name: "クリーム", light: "#fffcf6", dark: "#22211c" },
  { key: "sakura", name: "さくら", light: "#fef8f9", dark: "#251f22" },
  { key: "peach", name: "ピーチ", light: "#fff9f4", dark: "#25201c" },
  { key: "lemon", name: "レモン", light: "#fffceb", dark: "#24221b" },
  { key: "mint", name: "ミント", light: "#f5fcf6", dark: "#1b251f" },
  { key: "blue", name: "あお", light: "#f5fafe", dark: "#1b222a" },
  { key: "aqua", name: "みずいろ", light: "#f3faf9", dark: "#1a2524" },
  { key: "lavender", name: "ラベンダー", light: "#f8f5fe", dark: "#211e2a" },
  { key: "lilac", name: "ライラック", light: "#fbf6fc", dark: "#251f2a" },
  { key: "gray", name: "ライトグレー", light: "#f7f8fa", dark: "#25262a" },
  { key: "beige", name: "ベージュ", light: "#faf8f3", dark: "#24211b" },
];

export function backgroundName(key: string): string {
  return backgroundOptions.find((o) => o.key === key)?.name ?? "標準";
}

/** 背景の色。空や知らない名前は標準(システムの背景) */
export function backgroundColor(key: string, scheme: Scheme): string {
  const o = key ? backgroundOptions.find((x) => x.key === key) : undefined;
  if (!o) return "var(--system-background)";
  return scheme === "dark" ? o.dark : o.light;
}
