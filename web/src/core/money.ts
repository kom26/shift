import { roundHalfAway } from "./json";

export const Money = {
  /** 円単位に四捨五入し、¥ とカンマ区切りで返す */
  yen(value: number): string {
    const r = roundHalfAway(value);
    return "¥" + (r < 0 ? "-" : "") + String(Math.abs(r)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  },
};
