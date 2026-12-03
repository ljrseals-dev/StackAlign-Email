import { describe, expect, it } from "vitest";
import { blockRegistry } from "../src/registry";

describe("block registry", () => {
  it("exposes exactly the eight required typed blocks", () => {
    expect(Object.keys(blockRegistry).sort()).toEqual(["button", "columns", "divider", "heading", "html", "image", "paragraph", "spacer"]);
    for (const definition of Object.values(blockRegistry)) {
      expect(definition.type).toBeTruthy();
      expect(definition.label).toBeTruthy();
      expect(definition.defaultProps).toBeDefined();
      expect(Array.isArray(definition.fields)).toBe(true);
      expect(typeof definition.renderEmail).toBe("function");
      expect(typeof definition.renderWeb).toBe("function");
    }
  });
});

