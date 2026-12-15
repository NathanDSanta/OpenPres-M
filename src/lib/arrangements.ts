import type { Arrangement, Presentation } from "@/types";

/** Metadata key of a song's own default arrangement (servers that present it). */
export const META_ARRANGEMENT = "arrangement";

/**
 * The arrangement a song is presented with when none is chosen, as the server picks it: its
 * own default, else the one called `general`, else "default" (as written).
 */
export function presentingArrangement(presentation: Presentation, arrangements: Arrangement[], general: string): string {
  const named = (n: string) => arrangements.find((a) => a.name.toLowerCase() === n.trim().toLowerCase())?.name;
  const own = presentation.metadata[META_ARRANGEMENT]?.trim();
  if (own === "default") return "default";
  return (own && named(own)) || (general.trim() && named(general)) || "default";
}
