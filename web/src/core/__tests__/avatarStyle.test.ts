import { expect, test } from "vitest";
import { AvatarStyle } from "../avatarStyle";

test("同じ uid はいつも同じ色で、パレットの中から選ばれる", () => {
  expect(AvatarStyle.color("abc")).toBe(AvatarStyle.color("abc"));
  expect(AvatarStyle.palette).toContain(AvatarStyle.color("FiO92cEsHBRYp1vFZtjghs6to2M2"));
  // iOS と同じ計算: ("a"=97, "b"=98, "c"=99) → ((97*31+98)*31+99) & 0xFFFF = 96354 & 0xFFFF = 30818 → 30818 % 8 = 2
  expect(AvatarStyle.color("abc")).toBe(AvatarStyle.palette[2]);
});

test("頭文字と、背景色の指定と、写真", () => {
  expect(AvatarStyle.initial(" こもり ")).toBe("こ");
  expect(AvatarStyle.initial("")).toBe("?");
  expect(AvatarStyle.customBackground("bg:#112233")).toBe("#112233");
  expect(AvatarStyle.customBackground("😀")).toBeNull();
  expect(AvatarStyle.photo("img:AAAA")).toBe("data:image/jpeg;base64,AAAA");
});
