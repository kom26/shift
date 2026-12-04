import { useEffect, useRef, useState } from "react";
import { FirstTutorial } from "./firstTutorial";

type Item = (typeof FirstTutorial.items)[number];

/** 最初の紹介(FirstTutorialView.swift)。最初の画面で 4 つを並べ、「4つ見る」で動画のページへ */
export function FirstTutorialView({ onStart, onLater }: { onStart: () => void; onLater: () => void }) {
  const [inPages, setInPages] = useState(false);
  const items = FirstTutorial.items;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 2400, background: "var(--system-background)", paddingTop: "var(--safe-top)", paddingBottom: "var(--safe-bottom)", overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: "var(--safe-top) 0 var(--safe-bottom)", transform: `translateX(${inPages ? -100 : 0}%)`, transition: "transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1)" }}>
        <Intro items={items} onPages={() => setInPages(true)} onLater={onLater} />
      </div>
      <div style={{ position: "absolute", inset: "var(--safe-top) 0 var(--safe-bottom)", transform: `translateX(${inPages ? 0 : 100}%)`, transition: "transform 300ms cubic-bezier(0.2, 0.9, 0.3, 1)" }}>
        {inPages && <Pages items={items} onStart={onStart} />}
      </div>
    </div>
  );
}

const primary: React.CSSProperties = { width: "100%", minHeight: 52, borderRadius: 999, background: "var(--accent)", color: "var(--on-accent)", fontSize: 17, fontWeight: 700 };

function Intro({ items, onPages, onLater }: { items: Item[]; onPages: () => void; onLater: () => void }) {
  /**
   * 画面の高さに合わせて、紹介の画像を小さくする(下のボタンまで、1 画面に収める)。
   * 見出し・ボタン・すき間の分(およそ 262px)を除いた高さを、4 枚で分ける
   */
  const posterH = `clamp(64px, calc((100dvh - var(--safe-top) - var(--safe-bottom) - 262px) / ${items.length} - 16px), 112px)`;
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", padding: "0 16px 8px" }}>
      {/* 収まらない画面(とても小さい端末)では、ここだけスクロールする。ボタンはいつも下に出す */}
      <div style={{ flex: 1, minHeight: 0, overflowY: "auto", display: "flex", flexDirection: "column", gap: 16, paddingBottom: 16 }}>
        <div style={{ padding: "24px 4px 0", display: "flex", flexDirection: "column", gap: 8 }}>
          <span style={{ fontSize: 26, fontWeight: 700 }}>シフトパレットへようこそ</span>
          <span style={{ fontSize: 14, color: "var(--secondary-label)" }}>はじめに、便利な使い方を{items.length}つ紹介します。</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {items.map((item) => (
            <div key={item.id} style={{ display: "flex", alignItems: "center", gap: 14, padding: "8px 14px 8px 8px", borderRadius: 18, background: "var(--secondary-system-background)" }}>
              <Poster item={item} style={{ height: posterH, width: "auto", aspectRatio: "52 / 112" }} />
              <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 16, fontWeight: 700 }}>{item.title}</span>
                <span style={{ fontSize: 13, color: "var(--secondary-label)" }}>{item.text}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "none" }}>
        <button type="button" onClick={onPages} style={primary}>{items.length}つ見る</button>
        <button type="button" onClick={onLater} style={{ minHeight: 48, fontSize: 16, fontWeight: 700, color: "var(--accent)" }}>あとで見る</button>
      </div>
    </div>
  );
}

/** 動画のページ(スワイプでも、「次へ」でも行き来できる) */
function Pages({ items, onStart }: { items: Item[]; onStart: () => void }) {
  const [page, setPage] = useState(0);
  const last = items.length - 1;
  const scroller = useRef<HTMLDivElement>(null);
  const go = (i: number) => {
    const el = scroller.current;
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
  };
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", gap: 16, padding: "0 16px 8px" }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <span style={{ width: 72, height: 44 }} />
        <span style={{ flex: 1, display: "flex", justifyContent: "center", gap: 8 }}>
          {items.map((_, i) => (
            <span key={i} style={{ height: 8, width: i === page ? 24 : 8, borderRadius: 4, background: i === page ? "var(--accent)" : "var(--system-gray4)", transition: "width 200ms" }} />
          ))}
        </span>
        {/* 「スキップ」は、「使い始める」のあるページまで進める(最後のページでは出さない) */}
        <button type="button" onClick={() => go(last)} disabled={page === last}
          style={{ width: 72, height: 44, textAlign: "right", fontSize: 14, fontWeight: 700, color: "var(--accent)", opacity: page === last ? 0 : 1 }}>スキップ</button>
      </div>
      <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}
        style={{ flex: 1, minHeight: 0, display: "flex", overflowX: "auto", scrollSnapType: "x mandatory", scrollbarWidth: "none", margin: "0 -16px" }}>
        {items.map((item, i) => (
          <div key={item.id} style={{ flex: "0 0 100%", scrollSnapAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 16, padding: "0 24px" }}>
            {/* 動画の大きさを、この枠の幅と高さの両方から決める(縦横比を保ったまま収める) */}
            <div style={{ flex: 1, minHeight: 0, alignSelf: "stretch", display: "flex", alignItems: "center", justifyContent: "center", containerType: "size" }}>
              <Video item={item} active={page === i} />
            </div>
            <div style={{ minHeight: 96, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, textAlign: "center" }}>
              <span style={{ fontSize: 22, fontWeight: 700 }}>{item.title}</span>
              <span style={{ fontSize: 14, color: "var(--secondary-label)" }}>{item.text}</span>
            </div>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => (page === last ? onStart() : go(page + 1))} style={primary}>{page === last ? "使い始める" : "次へ"}</button>
    </div>
  );
}

function Poster({ item, style }: { item: Item; style?: React.CSSProperties }) {
  return (
    <img src={`/tutorial/tutorial${item.id}.jpg`} alt="" aria-hidden
      style={{ objectFit: "cover", borderRadius: 10, border: "0.5px solid var(--separator)", flex: "none", ...style }} />
  );
}

/** 音なし・ボタンなしで、ずっと繰り返す動画。動きを減らす設定のときは、止まった 1 コマだけ */
function Video({ item, active }: { item: Item; active: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  const reduceMotion = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (active) void v.play().catch(() => {});
    else {
      // 見えなくなったら止めて、戻ってきたときは、はじめから流す
      v.pause();
      v.currentTime = 0;
    }
  }, [active]);
  // 枠に収まる、いちばん大きい大きさ(幅は 204 まで)。縦横比は動画と同じ 390:844 のまま(端が切れないように)
  const box: React.CSSProperties = { width: "min(204px, 100cqw, calc(100cqh * 390 / 844))", height: "auto", aspectRatio: "390 / 844", borderRadius: 10, objectFit: "cover", border: "0.5px solid var(--separator)", flex: "none" };
  if (reduceMotion) return <Poster item={item} style={box} />;
  return <video ref={ref} src={`/tutorial/tutorial${item.id}.mp4`} poster={`/tutorial/tutorial${item.id}.jpg`} muted loop playsInline aria-label={item.title + "の動画"} style={box} />;
}
