import { describe, expect, it } from "vitest";
import { MAIN_NAV, currentState } from "../nav";

const marked = (path: string) => MAIN_NAV.flatMap((i) => (currentState(path, i) ? [`${i.label}:${currentState(path, i)}`] : []));

describe("current menu item", () => {
  it("marks one item at most", () => {
    expect(marked("/")).toEqual([]);
    expect(marked("/papers/123")).toEqual([]);
    expect(marked("/past-papers")).toEqual(["past papers:page"]);
    expect(marked("/past-papers/0580")).toEqual(["past papers:true"]);
    expect(marked("/check/new")).toEqual(["AI help:true"]);
    expect(marked("/upgrade")).toEqual(["pricing:true"]);
  });
});
