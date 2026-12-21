import { describe, expect, it } from "vitest";
import { contentToText, fileStem, texToText, toWinAnsi, truncateToWidth, wrapText } from "../text";

const mono = (s: string) => s.length; // 1 unit per character

describe("toWinAnsi", () => {
  it("keeps Latin-1 and Windows-1252 characters", () => {
    expect(toWinAnsi("café × ÷ ± ° ½ “quotes” – — … €")).toBe("café × ÷ ± ° ½ “quotes” – — … €");
  });
  it("maps common symbols the standard fonts can't encode", () => {
    expect(toWinAnsi("x ≤ 3 − y ≥ 2 → π √")).toBe("x <= 3 - y >= 2 -> pi sqrt");
    expect(toWinAnsi("H₂O and x⁴")).toBe("H2O and x^4");
    expect(toWinAnsi("x² ∴ y ∵ z ∝ w ∆t 1⁄2")).toBe("x² so  y because  z  prop. to  w Deltat 1/2");
    expect(toWinAnsi("৳299")).toBe("Tk 299");
    expect(toWinAnsi("μ")).toBe("µ");
  });
  it("strips accents it can't keep and replaces the rest", () => {
    expect(toWinAnsi("ā")).toBe("a");
    expect(toWinAnsi("বাংলা")).toMatch(/^\?+$/);
    expect(toWinAnsi("a\u200bb\u00a0c")).toBe("ab c");
  });
  it("keeps newlines and drops other control characters", () => {
    expect(toWinAnsi("a\r\nb\u0007")).toBe("a\nb");
  });
});

describe("texToText", () => {
  it("turns fractions, roots and powers into readable text", () => {
    expect(texToText("\\frac{2x+1}{3} = x - 4")).toBe("(2x+1)/3 = x - 4");
    expect(texToText("\\sqrt{x^2 + 1}")).toBe("sqrt(x² + 1)");
    expect(texToText("x^{3} \\times 10^{-4}")).toBe("x³ × 10^(-4)");
    expect(texToText("45^\\circ")).toBe("45°");
  });
  it("unwraps chemistry and text commands", () => {
    expect(texToText("\\ce{2H2 + O2 -> 2H2O}")).toBe("2H2 + O2 -> 2H2O");
    expect(texToText("\\text{speed} = \\frac{d}{t}")).toBe("speed = d/t");
    expect(texToText("\\left( a \\right) \\pi r^2")).toBe("( a ) pi r²");
  });
});

describe("contentToText", () => {
  it("reads paragraphs with text, math and chem inlines", () => {
    const c = {
      v: 1,
      blocks: [
        { type: "paragraph", inlines: [{ type: "text", text: "Solve " }, { type: "math", tex: "\\frac{1}{2}x = 4" }, { type: "text", text: "." }] },
        { type: "math_block", tex: "x = 8" },
        { type: "chem", tex: "\\ce{NaCl}" },
      ],
    };
    expect(contentToText(c)).toBe("Solve 1/2x = 4.\nx = 8\nNaCl");
  });
  it("reads tables, options and lists, and skips answer space", () => {
    const c = {
      v: 1,
      blocks: [
        { type: "table", header: [["x", "y"]], rows: [[["1"], ["3"]], [[{ type: "text", text: "2" }], ["5"]]] },
        { type: "options", items: [{ label: "A", blocks: [{ type: "paragraph", inlines: [{ type: "text", text: "red" }] }] }, { inlines: [{ type: "text", text: "blue" }] }] },
        { type: "list", items: [[{ type: "text", text: "one" }], "two"] },
        { type: "answer_space", kind: "lines", lines: 4 },
        { type: "image", alt: "a circuit" },
      ],
    };
    expect(contentToText(c).split("\n")).toEqual(["x | y", "1 | 3", "2 | 5", "A red", "B blue", "• one", "• two", "[figure: a circuit]"]);
  });
  it("never throws on junk", () => {
    expect(contentToText(null)).toBe("");
    expect(contentToText({ v: 1 })).toBe("");
    expect(contentToText({ v: 1, blocks: [null, 3, { type: "weird" }] })).toBe("");
    expect(contentToText("  plain  ")).toBe("plain");
  });
});

describe("wrapText", () => {
  it("wraps greedily and keeps paragraphs", () => {
    expect(wrapText("the quick brown fox jumps", 10, mono)).toEqual(["the quick", "brown fox", "jumps"]);
    expect(wrapText("a\n\nb", 10, mono)).toEqual(["a", "", "b"]);
  });
  it("breaks words longer than a line", () => {
    expect(wrapText("abcdefghijkl xy", 5, mono)).toEqual(["abcde", "fghij", "kl xy"]);
  });
  it("never returns a line wider than the limit (except single characters)", () => {
    const lines = wrapText("lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor", 12, mono);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(12);
  });
});

describe("misc", () => {
  it("truncates with an ellipsis", () => {
    expect(truncateToWidth("hello world", 20, mono)).toBe("hello world");
    expect(truncateToWidth("hello world", 6, mono)).toBe("hello…");
  });
  it("makes safe file names", () => {
    expect(fileStem("0580 Maths — Algebra & Graphs!")).toBe("0580-maths-algebra-graphs");
    expect(fileStem("বাংলা")).toBe("paper");
  });
});
