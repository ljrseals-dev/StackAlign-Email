import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { STARTER_FUNNELS } from "../src/templates";

const dir = join(dirname(fileURLToPath(import.meta.url)), "..", "templates");
describe("starter funnel JSON files", () => {
  it("match the in-code templates (run with WRITE_TEMPLATES=1 to regenerate)", () => {
    if (process.env.WRITE_TEMPLATES) { mkdirSync(dir, { recursive: true }); for (const f of STARTER_FUNNELS) writeFileSync(join(dir, `${f.slug}.json`), JSON.stringify(f, null, 2) + "\n"); }
    expect(STARTER_FUNNELS).toHaveLength(8);
    for (const f of STARTER_FUNNELS) {
      const file = join(dir, `${f.slug}.json`);
      expect(existsSync(file), file).toBe(true);
      expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(JSON.parse(JSON.stringify(f)));
    }
  });
});
