import { expect, test } from "vitest";
import { SyncedPrefs } from "../../../core/syncedPrefs";
import { MemoryDefaults } from "../../../platform/defaults";
import { FirstTutorial } from "../firstTutorial";

test("showsUntilStartIsPressed", () => expect(FirstTutorial.shouldShow(new MemoryDefaults(), false)).toBe(true));

test("hiddenOnceDone", () => {
  const d = new MemoryDefaults();
  d.set(FirstTutorial.doneKey, true);
  expect(FirstTutorial.shouldShow(d, false)).toBe(false);
});

test("hiddenWhileAnInviteIsWaiting", () => expect(FirstTutorial.shouldShow(new MemoryDefaults(), true)).toBe(false));

test("doneFlagIsSyncedAndNotClearedByAccountWithoutIt", () => {
  const d = new MemoryDefaults();
  d.set(FirstTutorial.doneKey, true);
  SyncedPrefs.write({}, d);
  expect(d.get(FirstTutorial.doneKey)).toBe(true);
  expect(SyncedPrefs.read(d)[FirstTutorial.doneKey]).toBe("b:1");
  const other = new MemoryDefaults();
  SyncedPrefs.write({ tutorialDone: "b:1" }, other);
  expect(other.get(FirstTutorial.doneKey)).toBe(true);
});
