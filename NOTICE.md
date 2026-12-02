# Third-party notices

## The Tale («Сказка»)

Game mechanics of Amber Tails are inspired by and partly ported from The Tale (https://the-tale.org).
Data is taken from the repositories of https://github.com/the-tale:

- `the-tale` — lore (`docs/lore/*.csv`: monsters, artifacts, companions, abilities, collection books),
  game enums (cards, races, habits, archetypes, companion abilities and others), hero ability parameters,
  balance constants, lexicon keys;
- `questgen` — quest types and choice markers;
- `deworld` — the world generator was run by `scripts/generate_world.py` with the map power points and
  biome tables of `the-tale/game/map` (`bioms.xls`) for the first map; the current map, city names and roads
  are our own (`scripts/generate_landscape.py`);
- `the-tale/game/places`, `game/persons`, `game/map/storage`, `tt_logic/politic_power` — city effects,
  specializations, Masters' economics (`economic.xls`), cell safety/transport and power fractions, ported to
  TypeScript in `api/_lib/world.ts`;
- `pynames` (https://github.com/Tiendil/pynames, same author, BSD-3-Clause) — names of Masters with Russian
  case forms, generated as in `the-tale/game/names.py`;
- `utg`, `tt_docs` — studied and partly extracted to `data/the-tale/` (design documents, licenses).

Extraction: `scripts/extract_the_tale.py` → `data/the-tale/`; conversion: `scripts/build_tale_data.py` and
`scripts/convert_lore.py` → `api/_lib/tale.ts` and `public/lore/*.json`. What is ported is listed in
`docs/THE_TALE_PORT.md`. The game engine itself (`api/_lib/engine.ts`) is new code.

Not taken from The Tale: the bestiary (names, kinds, loot and descriptions of all monsters, `data/amber/mobs.json`)
and hero texts (races, archetypes, habits, history, town pastimes, `data/amber/heroes.json`, `api/_lib/setting.ts`)
are original Amber Tails content. Monster levels, abilities and drop tables still follow The Tale's data.
Names and texts of artifacts, companions, companion traits, hero abilities, cards and collection items are
original Amber Tails content (`data/amber/*.json`, applied by `scripts/amber_content.py`); from The Tale only
their ids, order, levels, slots, effects and balance numbers are kept.

That material is distributed under the BSD 3-Clause License:

    Copyright (c) 2012-2017, Yaletski Aliaksei (the-tale 2012, questgen 2013, utg 2014, tt_docs 2017, deworld 2012, pynames 2012)
    All rights reserved.

The full license text is in `LICENSE-THE-TALE`. It is also shown in the game on the
"О проекте" page. Per clause 3, the name of The Tale and its contributors is not used
to endorse or promote Amber Tails. Individual descriptions keep their author credit
(the «Автор» field) in the in-game encyclopedia.
