import type { CampaignVariant } from "./types";

function hash32(input: string): number {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic assignment independent of iteration order and process restarts. */
export function assignVariant(contactId: string, variants: CampaignVariant[], seed: string): CampaignVariant {
  if (variants.length === 0) throw new Error("At least one campaign variant is required.");
  const totalWeight = variants.reduce((sum, variant) => sum + variant.weight, 0);
  if (variants.some((variant) => !Number.isFinite(variant.weight) || variant.weight <= 0) || totalWeight <= 0) {
    throw new RangeError("Variant weights must be positive finite numbers.");
  }
  let point = (hash32(`${seed}:${contactId}`) / 0x1_0000_0000) * totalWeight;
  for (const variant of variants) {
    point -= variant.weight;
    if (point < 0) return variant;
  }
  return variants[variants.length - 1]!;
}

export function splitAbTest<T>(items: T[], samplePercent: number, seed: string, keyOf: (item: T) => string): { sample: T[]; remainder: T[] } {
  if (!Number.isFinite(samplePercent) || samplePercent <= 0 || samplePercent >= 100) {
    throw new RangeError("A/B sample percentage must be greater than 0 and less than 100.");
  }
  const sample: T[] = [];
  const remainder: T[] = [];
  for (const item of items) {
    const bucket = hash32(`${seed}:${keyOf(item)}`) % 10_000;
    (bucket < samplePercent * 100 ? sample : remainder).push(item);
  }
  return { sample, remainder };
}
