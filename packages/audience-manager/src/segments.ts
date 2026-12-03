import { getAudienceDatabase } from "./database";
import type { Contact, Segment, SegmentFilter } from "./types";

function matches(contact: Contact, filter: SegmentFilter): boolean {
  switch (filter.field) {
    case "status": return contact.status === filter.value;
    case "jurisdiction": return contact.jurisdiction === filter.value;
    case "tag": return contact.tags.includes(filter.value);
    case "createdAt": return filter.operator === "before" ? contact.createdAt < filter.value : contact.createdAt > filter.value;
    case "email": return contact.email.toLowerCase().includes(filter.value.toLowerCase());
  }
}

/** Resolve a segment with indexed Dexie constraints first, then apply residual predicates. */
export async function resolveSegment(segment: Segment): Promise<Contact[]> {
  const db = getAudienceDatabase();
  if (segment.match === "any") {
    const allContacts = await db.contacts.toArray();
    return allContacts.filter((contact) => segment.filters.some((filter) => matches(contact, filter)));
  }
  const indexed = segment.filters.find((filter): filter is Extract<SegmentFilter, { field: "status" | "jurisdiction" | "tag" }> =>
    (filter.field === "status" || filter.field === "jurisdiction" || filter.field === "tag") &&
    (filter.field !== "tag" || filter.operator === "contains")
  );
  let candidates: Contact[];
  if (!indexed) candidates = await db.contacts.toArray();
  else if (indexed.field === "status") candidates = await db.contacts.where("status").equals(indexed.value).toArray();
  else if (indexed.field === "jurisdiction") candidates = await db.contacts.where("jurisdiction").equals(indexed.value).toArray();
  else candidates = await db.contacts.where("tags").equals(indexed.value).toArray();
  return candidates.filter((contact) => segment.match === "all"
    ? segment.filters.every((filter) => matches(contact, filter))
    : segment.filters.some((filter) => matches(contact, filter)));
}
