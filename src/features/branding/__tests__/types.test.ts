import { describe, expect, it } from "vitest";
import { assetPaths, defaultSettings, exampleSettings, isOwnAssetPath, normaliseColour, ownAssetsOnly, parseSettings } from "../types";

const UID = "11111111-2222-4333-8444-555555555555";
const OTHER = "99999999-2222-4333-8444-555555555555";

describe("parseSettings", () => {
  it("gives safe defaults for nothing at all", () => {
    for (const raw of [undefined, null, 5, "x", [], {}, { logo: "nope", watermark: [], header: 3 }]) {
      const s = parseSettings(raw);
      expect(s.watermark.kind).toBe("none");
      expect(s.header.left).toBe("{title}");
      expect(s.footer.right).toBe("Page {page} of {pages}");
      expect(s.cover.show).toBe(true);
      expect(s.font).toBe("sans");
    }
    expect(parseSettings({})).toEqual(defaultSettings());
  });

  it("never throws on hostile input", () => {
    const evil = { watermark: { opacity: { a: 1 }, rotation: "x", text: 12, colour: {} }, footer: null, cover: { fields: 7 }, font: { x: 1 } };
    expect(() => parseSettings(evil)).not.toThrow();
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => parseSettings(circular)).not.toThrow();
  });

  it("falls back field by field, keeping the good ones", () => {
    const s = parseSettings({
      institution: "Dhaka Grammar",
      watermark: { kind: "text", text: "DRAFT", opacity: "high", rotation: 200, size: -5, position: "middle", colour: "red" },
      header: { left: 42, centre: "{subject}" },
      font: "comic",
      accent: "#ABC",
    });
    expect(s.institution).toBe("Dhaka Grammar");
    expect(s.watermark).toMatchObject({ kind: "text", text: "DRAFT", opacity: 0.12, rotation: 90, size: 10, position: "centre", colour: "#808080" });
    expect(s.header).toMatchObject({ left: "{title}", centre: "{subject}", right: "{code} {subject}" });
    expect(s.font).toBe("sans");
    expect(s.accent).toBe("#aabbcc");
  });

  it("clamps numbers and cuts long text", () => {
    const s = parseSettings({ watermark: { kind: "text", text: "x".repeat(200), opacity: 5, rotation: -500, size: 1000 }, header: { left: "y".repeat(500) } });
    expect(s.watermark.text).toHaveLength(60);
    expect(s.watermark.opacity).toBe(0.4);
    expect(s.watermark.rotation).toBe(-90);
    expect(s.watermark.size).toBe(90);
    expect(s.header.left).toHaveLength(100);
    expect(parseSettings({ watermark: { opacity: 0 } }).watermark.opacity).toBe(0.03);
    expect(parseSettings({ watermark: { opacity: Number.NaN } }).watermark.opacity).toBe(0.12);
  });

  it("strips control characters and unknown keys", () => {
    const s = parseSettings({ institution: "A\u0000B\nC", evil: { x: 1 } }) as Record<string, unknown>;
    expect(s.institution).toBe("A B C");
    expect("evil" in s).toBe(false);
  });

  it("round-trips its own output", () => {
    const e = exampleSettings();
    expect(parseSettings(JSON.parse(JSON.stringify(e)))).toEqual(e);
  });
});

describe("colours", () => {
  it("normalises", () => {
    expect(normaliseColour("#FFF")).toBe("#ffffff");
    expect(normaliseColour("12AB34")).toBe("#12ab34");
    expect(normaliseColour("blue")).toBeNull();
    expect(normaliseColour(5)).toBeNull();
  });
});

describe("asset paths", () => {
  it("accepts only a file inside the owner's folder", () => {
    expect(isOwnAssetPath(`${UID}/logo-1.png`, UID)).toBe(true);
    expect(isOwnAssetPath(`${UID.toUpperCase()}/logo-1.png`, UID)).toBe(true);
    expect(isOwnAssetPath(`${OTHER}/logo-1.png`, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}/../${OTHER}/a.png`, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}/sub/a.png`, UID)).toBe(false);
    expect(isOwnAssetPath(`/${UID}/a.png`, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}/`, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}/a b.png`, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}/..png`, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}x/a.png`, UID)).toBe(false);
    expect(isOwnAssetPath(null, UID)).toBe(false);
    expect(isOwnAssetPath(`${UID}/a.png`, "")).toBe(false);
  });

  it("schema drops malformed paths; ownAssetsOnly drops other people's", () => {
    const raw = { logo: { path: "../../etc/passwd" }, watermark: { kind: "image", path: `${OTHER}/w.png` } };
    const parsed = parseSettings(raw);
    expect(parsed.logo.path).toBeNull();
    expect(parsed.watermark.path).toBe(`${OTHER}/w.png`);
    const mine = ownAssetsOnly(parsed, UID);
    expect(mine.watermark.path).toBeNull();
    const ok = ownAssetsOnly(parseSettings({ logo: { path: `${UID}/l.png` } }), UID);
    expect(assetPaths(ok)).toEqual([`${UID}/l.png`]);
  });
});
