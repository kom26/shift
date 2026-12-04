import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

/** この Web 版のビルド番号(作った日時。yyyyMMddHHmm、UTC)。アップデートのお知らせで、Firestore の config/app の webMinBuild と比べる */
const appBuild = Number(new Date().toISOString().replace(/\D/g, "").slice(0, 12));

export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(appBuild) },
  plugins: [
    react(),
    VitePWA({
      registerType: "prompt",
      includeAssets: ["fonts/*.ttf", "icons/*.png"],
      manifest: {
        name: "シフトパレット",
        short_name: "シフトパレット",
        description: "シフトと予定を、色で見やすく管理するカレンダー",
        lang: "ja",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,png,jpg,ttf,mp3,mp4,woff2}"],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: "/index.html",
        // iPhone の招待リンク(Universal Links)の確認ファイルと、招待の案内ページは、Service Worker に横取りさせない
        // (案内ページは段階 2 で PWA の中に移す)。
        // Firebase のログインの戻り先(/__/auth/handler)も横取りさせない(横取りすると、ログインが終わらずにトップに戻る)
        navigateFallbackDenylist: [/^\/\.well-known\//, /^\/join\//, /^\/__\//],
      },
    }),
  ],
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
