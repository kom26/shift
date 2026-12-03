import { expect, test } from "vitest";
import { decodeShiftEvent, encodeShiftEvent } from "../shiftEvent";
import { swiftJSON } from "../swiftJSON";

/**
 * iPhone(Swift の JSONEncoder、.sortedKeys)が書く文字列と同じになること。
 * 下の期待値は、iOS の JSONEncoder の書き方(キーの並び・「\/」・整数の書き方・nil を書かない)に合わせたもの
 */
test("キーを名前の順に並べ、「/」を「\\/」にし、整数は小数点なしで書く", () => {
  const e = decodeShiftEvent({
    id: "A", title: "カフェ", memo: "", color: "#8dbff2", startDate: "2026-12-01", endDate: "2026-12-01", placed: true, allDay: false,
    startTime: "09:00", endTime: "17:00", workHours: 7.0, url: "https://example.com/a", updatedAt: 1764652800.5,
  });
  expect(swiftJSON(encodeShiftEvent(e))).toBe(
    String.raw`{"allDay":false,"color":"#8dbff2","endDate":"2026-12-01","endTime":"17:00","id":"A","memo":"","placed":true,"startDate":"2026-12-01","startTime":"09:00","title":"カフェ","updatedAt":1764652800.5,"url":"https:\/\/example.com\/a","workHours":7}`,
  );
});

test("iPhone が書いた文字列を読み、書き直すと、同じ文字列に戻る(送り合いにならない)", () => {
  const fromIOS = String.raw`{"allDay":true,"barShowsTitle":true,"color":"#f28dae","endDate":"2026-12-10","id":"B","labelId":"L1","memo":"メモ\n2行目","ownColor":false,"placed":true,"reminders":[{"daysBefore":0,"id":"R1","kind":"notice","minutes":30,"timing":"before"}],"startDate":"2026-12-08","title":"旅行 \"東京\"","updatedAt":1764652800.123,"updatedBy":"こもり"}`;
  const e = decodeShiftEvent(JSON.parse(fromIOS));
  expect(swiftJSON(encodeShiftEvent(e))).toBe(fromIOS);
});

test("配列とネストした値も並べ替える", () => {
  expect(swiftJSON({ b: [{ z: 1, a: 2 }], a: null, c: undefined })).toBe(`{"a":null,"b":[{"a":2,"z":1}]}`);
});
