import { useMemo, type ReactNode } from "react";
import { ARTIFACTS, COMPANIONS, MOBS } from "../api/_lib/tale";
import { HERO_ARCHETYPES, HERO_CLASSES } from "../api/_lib/classes";
import { heroForm, nameForm } from "../api/_lib/speech";
import { PERSONS } from "../api/_lib/world";
import type { HeroState, DiaryEntry } from "../api/_lib/engine";
import { EntityLink, type EntityRoute } from "./EntityLink";

const references = new Map<string, EntityRoute | null>();
const normalize = (value: string) => value.toLocaleLowerCase("ru");

function addForms(map: Map<string, EntityRoute | null>, route: EntityRoute, forms: string[]) {
  for (const form of forms) {
    if (!form || form.length < 3) continue;
    const key = normalize(form);
    const existing = map.get(key);
    if (existing === undefined) map.set(key, route);
    else if (existing && (existing.kind !== route.kind || existing.id !== route.id)) map.set(key, null);
  }
}

let initialized = false;
function diaryIndex() {
  if (initialized) return references;
  initialized = true;
  for (const [kind, catalog] of [["mobs", MOBS], ["artifacts", ARTIFACTS], ["companions", COMPANIONS]] as const) {
    for (const [name] of catalog) addForms(references, { kind, id: name }, nameForm(name).word.forms);
  }
  for (const rank of [...HERO_ARCHETYPES, ...HERO_CLASSES]) addForms(references, { kind: "titles", id: rank.id }, [rank.name]);
  for (const person of PERSONS) addForms(references, { kind: "master", id: String(person.id) }, person.name);
  return references;
}

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function useDiaryReferences(hero: Pick<HeroState, "name" | "gender">) {
  return useMemo(() => {
    const index = new Map(diaryIndex());
    addForms(index, { kind: "hero", id: hero.name }, heroForm(hero).word.forms);
    const names = [...index].filter(([, route]) => route).map(([name]) => name)
      .sort((a, b) => b.length - a.length).map(escapeRegex).join("|");
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names})(?![\\p{L}\\p{N}])`, "giu");
    return (entry: DiaryEntry): ReactNode => {
      const parts: ReactNode[] = [];
      let last = 0;
      for (const match of entry.text.matchAll(pattern)) {
        const position = match.index!;
        const route = index.get(normalize(match[0]));
        if (!route) continue;
        // Ranks such as «страж» can also be common nouns in unrelated entries.
        if (route.kind === "titles" && entry.kind !== "ability" && entry.kind !== "level") continue;
        parts.push(entry.text.slice(last, position),
          <EntityLink key={position} kind={route.kind} id={route.id}>{match[0]}</EntityLink>);
        last = position + match[0].length;
      }
      return parts.length ? [...parts, entry.text.slice(last)] : entry.text;
    };
  }, [hero.name, hero.gender]);
}
