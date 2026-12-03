/** Swift の @Observable の代わり。変わったら購読している画面に知らせる */
export class Observable {
  private listeners = new Set<() => void>();
  /** 変わるたびに増える(React の useSyncExternalStore で、変わったかを見るのに使う) */
  version = 0;

  subscribe = (fn: () => void): (() => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  protected notify(): void {
    this.version++;
    for (const fn of [...this.listeners]) fn();
  }
}
