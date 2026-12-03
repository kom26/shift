import { useEffect, useSyncExternalStore } from "react";
import { usePref } from "../state/app";
import type { Scheme } from "./theme";

/** 設定の「外観」。端末の設定に合わせる / ライト / ダーク(Appearance.swift。初期値はライト) */
export type Appearance = "system" | "light" | "dark";
export const appearanceKey = "appearance";
export const appearanceTitle: Record<Appearance, string> = { system: "自動", light: "ライト", dark: "ダーク" };

const media = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)") : null;

function subscribeMedia(fn: () => void) {
  media?.addEventListener("change", fn);
  return () => media?.removeEventListener("change", fn);
}

/** いまの見え方(ライトかダーク)。<html data-scheme> も合わせる */
export function useScheme(): Scheme {
  const [appearance] = usePref<Appearance>(appearanceKey, "light");
  const systemDark = useSyncExternalStore(subscribeMedia, () => media?.matches ?? false);
  const scheme: Scheme = appearance === "system" ? (systemDark ? "dark" : "light") : appearance;
  useEffect(() => {
    document.documentElement.dataset.scheme = scheme;
    // 状態バーの色も、見え方に合わせる
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
    const meta = document.createElement("meta");
    meta.name = "theme-color";
    meta.content = scheme === "dark" ? "#000000" : "#ffffff";
    document.head.appendChild(meta);
  }, [scheme]);
  return scheme;
}
