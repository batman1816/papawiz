import { describe, expect, it } from "vitest";
import { qualLabel } from "../qual-label";

describe("qualLabel", () => {
  it("shows the names students search for", () => {
    expect(qualLabel("Pearson Edexcel International GCSE")).toBe("IGCSE");
    expect(qualLabel("Cambridge IGCSE")).toBe("IGCSE");
    expect(qualLabel("Cambridge O Level")).toBe("O Level");
    expect(qualLabel("Cambridge International AS & A Level")).toBe("AS & A Level");
    expect(qualLabel("Pearson Edexcel International Advanced Level")).toBe("International A Level");
  });
});
