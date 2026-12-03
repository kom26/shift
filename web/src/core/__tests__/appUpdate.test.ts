import { describe, expect, it } from "vitest";
import { decideUpdate } from "../appUpdate";

describe("AppUpdateTests", () => {
  it("decidesFromBuildAndConfig", () => {
    expect(decideUpdate(10, null)).toBe("none");
    expect(decideUpdate(10, { latestBuild: 12, minBuild: 11, mode: "soft" })).toBe("force");
    expect(decideUpdate(11, { latestBuild: 12, minBuild: 11, mode: "soft" })).toBe("soft");
    expect(decideUpdate(11, { latestBuild: 12, minBuild: 0, mode: "force" })).toBe("force");
    expect(decideUpdate(11, { latestBuild: 12, minBuild: 0, mode: "none" })).toBe("none");
    expect(decideUpdate(12, { latestBuild: 12, minBuild: 0, mode: "force" })).toBe("none");
  });
});
