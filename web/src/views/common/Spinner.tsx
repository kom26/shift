/** 読み込み中の、くるくる(ProgressView) */
export function Spinner({ size = 20 }: { size?: number }) {
  return <span aria-label="読み込み中" style={{ width: size, height: size, borderRadius: "50%", border: "2px solid var(--tertiary-label)", borderTopColor: "transparent", display: "inline-block", animation: "spin 0.8s linear infinite" }} />;
}
