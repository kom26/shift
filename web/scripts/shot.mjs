// 開発サーバーの画面を、Android の大きさ(412×915)で撮る。node scripts/shot.mjs <URL> <出力> [scheme] [操作JS]
import { chromium } from "playwright-core";
const [url, out, scheme = "light", action = "", taps = "[]"] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: scheme });
const logs = [];
page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") logs.push(m.type() + ": " + m.text()); });
page.on("pageerror", (e) => logs.push("pageerror: " + e.message));
await page.goto(url, { waitUntil: "networkidle" });
if (action) await page.evaluate(action);
await page.waitForTimeout(300);
// 画面の座標(CSS px)をタップする。[[x, y], ...]。[x, y, dy] は、その場所でスクロール(dy px)
for (const [x, y, dy] of JSON.parse(taps)) {
  if (dy !== undefined) {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, dy);
  } else await page.mouse.click(x, y);
  await page.waitForTimeout(450);
}
await page.waitForTimeout(1500);
await page.screenshot({ path: out });
console.log(logs.join("\n") || "no console errors");
await browser.close();
