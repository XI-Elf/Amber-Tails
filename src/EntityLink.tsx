import type { ReactNode } from "react";

export const LORE_LABELS = {
  mobs: "Бестиарий", artifacts: "Артефакты", races: "Народы", factions: "Фракции", titles: "Титулы и классы",
  companions: "Спутники", abilities: "Способности", cards: "Карты Хранителя", collection: "Коллекция",
  community: "Записи игроков",
} as const;
export type LoreKind = keyof typeof LORE_LABELS;
export type EntityKind = LoreKind | "regions" | "hero" | "profile" | "master";
export type EntityRoute = { kind: EntityKind; id: string };

export const entityHref = (kind: EntityKind, id: string | number) => `#/entry/${kind}/${encodeURIComponent(id)}`;

export function readEntityRoute(): EntityRoute | null {
  const match = /^#\/entry\/([^/]+)\/([^/]+)$/.exec(location.hash);
  if (!match) return null;
  const [, kind, encoded] = match;
  if (!(Object.prototype.hasOwnProperty.call(LORE_LABELS, kind) || ["regions", "hero", "profile", "master"].includes(kind))) return null;
  try {
    const id = decodeURIComponent(encoded);
    return id.length <= 200 ? { kind: kind as EntityKind, id } : null;
  } catch {
    return null;
  }
}

export function EntityLink({ kind, id, children, className }: {
  kind: EntityKind; id: string | number; children?: ReactNode; className?: string;
}) {
  return <a className={className} href={entityHref(kind, id)}>{children ?? id}</a>;
}
