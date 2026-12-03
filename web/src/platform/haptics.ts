/**
 * iOS の触覚フィードバック(UIImpactFeedbackGenerator など)の代わり。
 * Android の Chrome では短い振動で代える(iOS ほど細かくはできない。振動できない端末では何もしない)
 */
export type HapticKind = "light" | "medium" | "selection" | "warning" | "error";

const patterns: Record<HapticKind, number | number[]> = {
  light: 8,
  medium: 15,
  selection: 5,
  warning: [12, 60, 12],
  error: [20, 50, 20, 50, 20],
};

export function haptic(kind: HapticKind): void {
  try {
    navigator.vibrate?.(patterns[kind]);
  } catch {
    // 振動できなくても動く
  }
}
