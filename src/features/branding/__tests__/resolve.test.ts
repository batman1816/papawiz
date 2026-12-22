import { describe, expect, it } from "vitest";
import { FEATURE, resolveBranding } from "../resolve";

const UID = "11111111-2222-4333-8444-555555555555";
const tpl = {
  institution: "DGS",
  logo: { path: `${UID}/l.png` },
  watermark: { kind: "text", text: "DRAFT" },
  header: { left: "custom" },
  accent: "#ff0000",
  font: "serif",
};

describe("resolveBranding: entitlement combinations", () => {
  it("free account: platform watermark on, nothing custom, whatever the template holds", () => {
    const p = resolveBranding([], tpl);
    expect(p.platformWatermark).toBe(true);
    expect(p.custom).toBe(false);
    expect(p.watermark).toBeNull();
    expect(p.settings.institution).toBe("");
    expect(p.settings.header.left).toBe("{title}");
    expect(p.settings.logo.path).toBeNull();
  });

  it("custom watermark alone: watermark yes, logo / header / cover no, platform still on", () => {
    const p = resolveBranding([FEATURE.customWatermark], tpl);
    expect(p.platformWatermark).toBe(true);
    expect(p.watermark?.text).toBe("DRAFT");
    expect(p.custom).toBe(false);
    expect(p.settings.header.left).toBe("{title}");
  });

  it("custom branding alone: header / logo yes, watermark no", () => {
    const p = resolveBranding([FEATURE.customBranding], tpl);
    expect(p.custom).toBe(true);
    expect(p.settings.header.left).toBe("custom");
    expect(p.settings.logo.path).toBe(`${UID}/l.png`);
    expect(p.watermark).toBeNull();
    expect(p.platformWatermark).toBe(true);
  });

  it("platform watermark goes away only with pdf.no_platform_watermark, never because of a template", () => {
    expect(resolveBranding([FEATURE.customBranding, FEATURE.customWatermark], tpl).platformWatermark).toBe(true);
    expect(resolveBranding([FEATURE.noPlatformWatermark], tpl).platformWatermark).toBe(false);
    expect(resolveBranding([FEATURE.noPlatformWatermark], { platformWatermark: true, hidePlatform: true }).platformWatermark).toBe(false);
    expect(resolveBranding([], { platformWatermark: false, hidePlatform: true, watermark: { kind: "none" } }).platformWatermark).toBe(true);
  });

  it("premium with everything", () => {
    const p = resolveBranding(Object.values(FEATURE), tpl);
    expect(p).toMatchObject({ platformWatermark: false, custom: true });
    expect(p.watermark?.kind).toBe("text");
  });

  it("an empty or kind none watermark is not drawn", () => {
    expect(resolveBranding(Object.values(FEATURE), { watermark: { kind: "text", text: "  " } }).watermark).toBeNull();
    expect(resolveBranding(Object.values(FEATURE), { watermark: { kind: "image" } }).watermark).toBeNull();
    expect(resolveBranding(Object.values(FEATURE), { watermark: { kind: "none", text: "X" } }).watermark).toBeNull();
  });

  it("no template and a null entitlement list are safe", () => {
    expect(resolveBranding(null, null).platformWatermark).toBe(true);
    expect(resolveBranding(undefined, undefined).custom).toBe(false);
    expect(resolveBranding(Object.values(FEATURE), "garbage").settings.cover.show).toBe(true);
  });
});
