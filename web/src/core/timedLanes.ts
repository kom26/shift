/**
 * 週表示の 1 日の列で、時間が重なる予定を、横に分けて並べるための割り当て。
 * 重なっている予定のまとまりごとに、同じ列数で等分する(重なっていない予定は、幅いっぱい)
 */
export interface TimedItem {
  id: string;
  /** 1 日の中での位置(0〜1) */
  top: number;
  bottom: number;
}

export interface TimedSlot {
  lane: number;
  count: number;
}

export const TimedLanes = {
  assign(items: TimedItem[]): Record<string, TimedSlot> {
    const sorted = [...items].sort((a, b) => a.top - b.top || a.bottom - b.bottom || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const result: Record<string, TimedSlot> = {};
    let cluster: { item: TimedItem; lane: number }[] = [];
    let laneEnds: number[] = [];
    let clusterEnd = -Infinity;

    const flush = () => {
      const count = Math.max(1, laneEnds.length);
      for (const c of cluster) result[c.item.id] = { lane: c.lane, count };
      cluster = [];
      laneEnds = [];
    };

    for (const it of sorted) {
      // 前のまとまりと重ならないなら、そこで区切る
      if (cluster.length && it.top >= clusterEnd) flush();
      let lane = laneEnds.findIndex((e) => e <= it.top);
      if (lane < 0) lane = laneEnds.length;
      if (lane === laneEnds.length) laneEnds.push(it.bottom);
      else laneEnds[lane] = it.bottom;
      cluster.push({ item: it, lane });
      clusterEnd = cluster.length === 1 ? it.bottom : Math.max(clusterEnd, it.bottom);
    }
    flush();
    return result;
  },
};
