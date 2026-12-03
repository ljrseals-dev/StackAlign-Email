import DOMPurify from "dompurify";

const FORBID_TAGS = [
  "base", "meta", "object", "embed", "iframe", "form",
  "link", "style", "noscript", "template", "svg", "math"
];

/**
 * Conservative baseline: strips inline styles and all image sources, so this
 * version does not load remote images. Production release still requires a
 * reviewed CSS sanitizer, MIME limits, and a separate-origin frame document.
 */
export function sanitizeEmailHtml(dirty: string): string {
  return DOMPurify.sanitize(dirty, {
    USE_PROFILES: { html: true },
    FORBID_TAGS,
    FORBID_ATTR: ["style", "src", "srcset", "formaction"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: true,
    RETURN_TRUSTED_TYPE: false
  });
}
