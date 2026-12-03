// アプリのアイコン(iOS の 1024px)から、PWA 用の大きさを作る。
// 絵柄は中央の 6 割ほどに収まっているので、マスク用(安全領域 8 割)にも、そのまま使える
import sharp from "sharp";
const src = "../ios/Shift/Assets.xcassets/AppIcon.appiconset/icon-1024.png";
for (const s of [192, 512]) await sharp(src).resize(s, s).png().toFile(`public/icons/icon-${s}.png`);
await sharp(src).resize(512, 512).png().toFile("public/icons/maskable-512.png");
await sharp(src).resize(180, 180).png().toFile("public/icons/apple-touch-icon.png");
await sharp(src).resize(48, 48).png().toFile("public/icons/favicon-48.png");
