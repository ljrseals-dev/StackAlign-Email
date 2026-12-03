// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createPageDocument, normalizePageDocument } from "../src/schema";
import { renderEmail } from "../src/renderers/email";
import { importEmailHtml } from "../src/import";
import { renderWeb } from "../src/renderers/web";
import { createBlock } from "../src/registry";

function createFixtureDocument() {
  const page = createPageDocument("Launch note", "email");
  page.blocks = [createBlock("heading", "heading-1"), createBlock("paragraph", "paragraph-1"), createBlock("button", "button-1")];
  page.blocks[0]!.props.text = "A new beginning";
  page.blocks[2]!.props.href = "https://example.com/start?src=email";
  return page;
}

describe("PageDocument renderers", () => {
  const doc = createFixtureDocument();

  it("renders deterministic table-based inline-styled email HTML", () => {
    const first = renderEmail(doc);
    expect(renderEmail(doc)).toBe(first);
    expect(first).toContain("<table role=\"presentation\"");
    expect(first).toContain("style=\"");
    expect(first).toContain("A new beginning");
    expect(first).toContain("href=\"https://example.com/start?src=email\"");
    expect(first).not.toMatch(/<img[^>]+tracking/i);
  });

  it("round-trips typed blocks and stable props through the StackAlign email import format", () => {
    const html = renderEmail(doc);
    const parsed = importEmailHtml(html, doc.id);
    expect(normalizePageDocument({ ...parsed, updatedAt: doc.updatedAt })).toEqual(normalizePageDocument(doc));
  });

  it("renders semantic web markup", () => {
    const markup = renderToStaticMarkup(renderWeb(doc));
    expect(markup).toContain("<main");
    expect(markup).toContain("<h1");
    expect(markup).toContain("<p");
    expect(markup).toContain("<a href=\"https://example.com/start?src=email\"");
  });
});

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { blockRegistry } from "../src/registry";

describe("email client compatibility fixtures", () => {
  const doc = createFixtureDocument();
  it.each(["gmail-wrapper.html", "outlook-wrapper.html"]) ("embeds as a presentation-table message in %s", (fixture) => {
    const wrapper = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "fixtures", fixture), "utf8");
    const html = renderEmail(doc);
    const composed = wrapper.replace("<!-- STACKALIGN_EMAIL_BODY -->", html);
    expect(composed).toContain("role=\"presentation\"");
    expect(composed).toContain("A new beginning");
    expect(composed).toContain("style=\"");
  });

  it("rejects executable URL schemes in typed links and images", () => {
    const page = createPageDocument("URL safety", "email");
    page.blocks = [
      { id: "bad-link", type: "button", props: { text: "Click", href: "javascript:alert(1)" } },
      { id: "bad-image", type: "image", props: { src: "data:text/html,<script>alert(1)</script>", alt: "bad" } }
    ];
    const html = renderEmail(page);
    expect(html).toContain('href="#"');
    expect(html).toContain('src="#"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("data:text/html");
  });

  it("sanitizes the explicit html block before email output", () => {
    const page = createPageDocument("Sanitizer test", "email");
    page.blocks = [{ id: "raw-html", type: "html", props: { html: "<p>Safe</p><script>alert(1)</script><img src=x onerror=alert(1)>" } }];
    const html = renderEmail(page);
    expect(html).toContain("Safe");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    expect(typeof blockRegistry.html.renderEmail).toBe("function");
  });
});
