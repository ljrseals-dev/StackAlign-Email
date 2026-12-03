import { describe, expect, it } from "vitest";
import { createPageDocument, parsePageDocument } from "../src/schema";

describe("PageDocument schema", () => {
  it("parses a versioned document and preserves stable block ids", () => {
    const document = createPageDocument("Schema test");
    document.blocks = [{ id: "stable-1", type: "heading", props: { text: "Hello" } }];
    expect(parsePageDocument(document)).toEqual(document);
  });
  it("rejects duplicate block ids and unsupported schema versions", () => {
    const document = createPageDocument();
    document.blocks = [{ id: "same", type: "heading", props: {} }, { id: "same", type: "button", props: {} }];
    expect(() => parsePageDocument(document)).toThrow(/duplicate id/);
    expect(() => parsePageDocument({ ...document, schemaVersion: 99 })).toThrow(/Unsupported PageDocument schema/);
  });
});
