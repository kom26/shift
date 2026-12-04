import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Observable } from "../core/observable";
import { gesture } from "../platform/gesture";
import { haptic } from "../platform/haptics";

/**
 * 予定バーの長押しドラッグ(iOS の DragState・.draggable・DropDelegate の代わり)。
 * 長押しで持ち上げ、指に付いて動き、離した場所のドロップ先に渡す
 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DropZone {
  /** ドロップ先の要素 */
  el: HTMLElement;
  /** 要素の中の位置から、置く先(日付など)を決める。置けない場所は null */
  resolve: (p: { x: number; y: number }, id: string) => string | null;
  /** 離した場所のセルの枠(要素の中の座標)。移動/コピーのメニューを、その下に出すのに使う */
  cellRect?: (p: { x: number; y: number }) => Rect;
  /** 上に来ている置き先が変わった(null は外れた) */
  onHover?: (target: string | null) => void;
  onDrop: (id: string, target: string) => void;
  /** 同じ場所で重なったときに優先する(大きいほど先) */
  priority?: number;
}

class DragController extends Observable {
  isDragging = false;
  draggingId: string | null = null;
  /** 週表示で、つかんだ側のセグメントが開始日から何日目か */
  grabOffsetDays = 0;
  /** 離したあと、移動/コピーの選択を待っている予定の id(元の予定を薄く出す) */
  pendingId: string | null = null;
  pendingDate: string | null = null;
  /** 直近のドロップ先のセルの枠(画面全体の座標) */
  dropRect: Rect = { x: 0, y: 0, width: 0, height: 0 };
  pointer = { x: 0, y: 0 };
  /** 指に付いて動く見た目と、つかんだ位置(見た目の左上からのずれ) */
  preview: ReactNode = null;
  grab = { x: 0, y: 0 };

  private zones = new Set<DropZone>();
  private hovered: DropZone | null = null;
  private hoverTarget: string | null = null;

  register(zone: DropZone): () => void {
    this.zones.add(zone);
    return () => {
      this.zones.delete(zone);
      if (this.hovered === zone) this.hovered = null;
    };
  }

  begin(id: string, preview: ReactNode, grab: { x: number; y: number }, pointer: { x: number; y: number }, grabOffsetDays = 0) {
    this.draggingId = id;
    this.grabOffsetDays = grabOffsetDays;
    this.preview = preview;
    this.grab = grab;
    this.pointer = pointer;
    this.isDragging = true;
    haptic("medium");
    this.notify();
    this.move(pointer);
  }

  private zoneAt(p: { x: number; y: number }): DropZone | null {
    let best: DropZone | null = null;
    for (const z of this.zones) {
      const r = z.el.getBoundingClientRect();
      if (p.x < r.left || p.x > r.right || p.y < r.top || p.y > r.bottom) continue;
      if (!best || (z.priority ?? 0) > (best.priority ?? 0)) best = z;
    }
    return best;
  }

  move(p: { x: number; y: number }) {
    if (!this.isDragging || !this.draggingId) return;
    this.pointer = p;
    const z = this.zoneAt(p);
    let target: string | null = null;
    if (z) {
      const r = z.el.getBoundingClientRect();
      target = z.resolve({ x: p.x - r.left, y: p.y - r.top }, this.draggingId);
    }
    if (z !== this.hovered) this.hovered?.onHover?.(null);
    if (z !== this.hovered || target !== this.hoverTarget) z?.onHover?.(target);
    this.hovered = z;
    this.hoverTarget = target;
    this.notify();
  }

  end(p: { x: number; y: number }) {
    if (!this.isDragging || !this.draggingId) return this.clear();
    const id = this.draggingId;
    const z = this.zoneAt(p);
    this.hovered?.onHover?.(null);
    if (z) {
      const r = z.el.getBoundingClientRect();
      const local = { x: p.x - r.left, y: p.y - r.top };
      const target = z.resolve(local, id);
      const cell = z.cellRect?.(local) ?? { x: local.x, y: local.y, width: 0, height: 0 };
      this.dropRect = { x: cell.x + r.left, y: cell.y + r.top, width: cell.width, height: cell.height };
      this.clear();
      if (target !== null) z.onDrop(id, target);
      return;
    }
    this.clear();
  }

  clear() {
    this.isDragging = false;
    this.draggingId = null;
    this.grabOffsetDays = 0;
    this.preview = null;
    this.hovered = null;
    this.hoverTarget = null;
    this.notify();
  }

  setPending(id: string | null, date: string | null) {
    this.pendingId = id;
    this.pendingDate = date;
    this.notify();
  }
}

export const drag = new DragController();

export function useDrag(): DragController {
  useSyncExternalStore(drag.subscribe, () => drag.version);
  return drag;
}

/** ドロップ先にする。zone は毎回新しくてよい(最新の関数を使う) */
export function useDropZone(ref: React.RefObject<HTMLElement | null>, zone: Omit<DropZone, "el">) {
  const latest = useRef(zone);
  latest.current = zone;
  /** いま登録している要素と、その登録の取り消し */
  const registered = useRef<{ el: HTMLElement; off: () => void } | null>(null);
  // 置き場の要素は、あとから出たり消えたりする(削除エリアは、ドラッグを始めてから出る)ので、描くたびに確かめて登録し直す
  useEffect(() => {
    const el = ref.current;
    if (registered.current?.el === el) return;
    registered.current?.off();
    registered.current = null;
    if (!el) return;
    const off = drag.register({
      el,
      resolve: (p, id) => latest.current.resolve(p, id),
      cellRect: (p) => latest.current.cellRect?.(p) ?? { x: p.x, y: p.y, width: 0, height: 0 },
      onHover: (t) => latest.current.onHover?.(t),
      onDrop: (id, t) => latest.current.onDrop(id, t),
      priority: latest.current.priority,
    });
    registered.current = { el, off };
  });
  // 画面から消えるときは、登録を取り消す
  useEffect(() => () => {
    registered.current?.off();
    registered.current = null;
  }, []);
}

/** 長押しで持ち上げるまでの時間(iOS の .draggable とほぼ同じ) */
const liftDelay = 450;
/** これより動いたら、長押しではなく、スワイプやスクロールとみなす */
const slop = 8;

export interface DragSourceOptions {
  id: string;
  /** 指に付いて動く見た目 */
  preview: () => ReactNode;
  grabOffsetDays?: number;
  /** 動かせないとき(長押しで詳細を開く) */
  disabled?: boolean;
  onLongPressDisabled?: () => void;
  onTap?: (e: React.PointerEvent) => void;
  /** 長押しで持ち上げたが、動かさずに指を離した(iOS の長押しメニューの代わりに使う) */
  onLongPressRelease?: () => void;
}

/**
 * 長押しでつかむ要素に付ける。タップは onTap に渡す。
 * 持ち上げたあとは、画面のスクロールを止めて、指に付いて動かす
 */
export function useDragSource(opts: DragSourceOptions) {
  const state = useRef<{ timer: number; start: { x: number; y: number }; lifted: boolean; moved: boolean; pointerId: number } | null>(null);
  const latest = useRef(opts);
  latest.current = opts;

  const cancel = () => {
    if (state.current) window.clearTimeout(state.current.timer);
    state.current = null;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    const el = e.currentTarget;
    const start = { x: e.clientX, y: e.clientY };
    const rect = el.getBoundingClientRect();
    const timer = window.setTimeout(() => {
      const s = state.current;
      if (!s || s.moved || gesture.claimed) return;
      const o = latest.current;
      if (o.disabled) {
        haptic("medium");
        o.onLongPressDisabled?.();
        state.current = null;
        return;
      }
      s.lifted = true;
      try {
        el.setPointerCapture(s.pointerId);
      } catch {
        // 指が離れていれば、つかまない
      }
      drag.begin(o.id, o.preview(), { x: start.x - rect.left, y: start.y - rect.top }, start, o.grabOffsetDays ?? 0);
    }, liftDelay);
    state.current = { timer, start, lifted: false, moved: false, pointerId: e.pointerId };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const s = state.current;
    if (!s) return;
    if (s.lifted) {
      drag.move({ x: e.clientX, y: e.clientY });
      return;
    }
    if (Math.hypot(e.clientX - s.start.x, e.clientY - s.start.y) > slop) {
      s.moved = true;
      window.clearTimeout(s.timer);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    const s = state.current;
    if (!s) return;
    window.clearTimeout(s.timer);
    const still = Math.hypot(e.clientX - s.start.x, e.clientY - s.start.y) <= slop;
    if (s.lifted && still && latest.current.onLongPressRelease) {
      drag.clear();
      latest.current.onLongPressRelease();
    } else if (s.lifted) drag.end({ x: e.clientX, y: e.clientY });
    else if (!s.moved && !gesture.claimed) latest.current.onTap?.(e);
    state.current = null;
  };

  const onPointerCancel = () => {
    if (state.current?.lifted) drag.clear();
    cancel();
  };

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  };
}

/** 持ち上げている間は、画面のスクロールを止める(touch-action だけでは止まらない場所がある) */
function blockScroll(e: TouchEvent) {
  if (drag.isDragging) e.preventDefault();
}
if (typeof document !== "undefined") document.addEventListener("touchmove", blockScroll, { passive: false });

/** 指に付いて動く見た目。アプリの一番上に 1 つだけ置く */
export function DragLayer() {
  const d = useDrag();
  if (!d.isDragging || !d.preview) return null;
  return createPortal(
    <div
      style={{
        position: "fixed", left: 0, top: 0, zIndex: 1000, pointerEvents: "none",
        transform: `translate(${d.pointer.x - d.grab.x}px, ${d.pointer.y - d.grab.y}px) scale(1.04)`,
        filter: "drop-shadow(0 4px 10px rgb(0 0 0 / 0.25))",
      }}
    >
      {d.preview}
    </div>,
    document.body,
  );
}
