# Watercolor atlas interface

Implements the first direction in «Исследование редизайна Amber Tails»:

- `src/tokens.css` owns the shared palette, typography, control size and light/dark tokens.
- `src/styles.css` owns shared buttons, tabs, panels, badges, tables and game controls. The existing Icon, Badge and Chapter React components remain shared.
- `src/encyclopedia.css` owns article, infobox, collection and arena layouts. The legacy `parchment.css` and `parchment-ui.css` overrides are removed, including their duplicated block in `styles.css`.
- The cover uses one panorama and four illustrated destinations, preserving actual routes and existing artwork. The existing hero image is only 508px wide; a future larger panorama can replace it without layout changes.
- Navigation collapses below 760px; encyclopedia sections become a labelled select. Article infoboxes flow beneath the heading on small screens.
- Map coordinates, cell selection, roads, ownership and world simulation are unchanged. Terrain has muted washes, city seals distinguish ranks and retain their display size during zoom. Cities also support Enter/Space. Mobile selections appear in a dismissible bottom panel.
- Gameplay, hero dossiers, chronicle and newspaper share the atlas palette and typography. No new lore or production data is introduced.
- Reduced-motion settings disable interface animation and smooth TOC scrolling.

## Validation

`npm run build` checks TypeScript and builds production assets. `npm test` runs the existing engine/world regression suite.

The UI smoke test uses mocked Supabase/game endpoints, never a real account. It checks eight routes at 1360px and 390px, horizontal overflow, mobile navigation, encyclopedia section switching, keyboard city selection, selection dismissal, zoom controls and JavaScript runtime errors. Screenshots are written to `.tmp/shots` for visual inspection.

```sh
npx esbuild scripts/ui-fixture.ts --bundle --platform=node --format=esm --outfile=.tmp/ui-fixture.mjs
node .tmp/ui-fixture.mjs
node scripts/test-atlas-ui.mjs
```

Playwright and its Chromium browser must be available. `PLAYWRIGHT_PATH` can point to an external Playwright installation; `CHROMIUM_PATH` can select an installed Chromium executable. The test starts and stops its own Vite server on port 5179.

Production API behavior, real sign-in and publication/deployment are outside this UI smoke test. Vite still reports the existing large JavaScript chunk warning.

## Painted manuscript composition

The game shell uses a decorative strip of the supplied reference image. CSS shows only the skyline; navigation, portraits, stats and article content remain real components. The portrait uses the actual hero race and gender. The lower hero sheet switches between chronicle, equipment and companion/skills with accessible labelled buttons. Encyclopedia introductions pair existing world/character illustrations with live text and a right-hand information box. Mobile layouts stack the sheets and retain the navigation drawer.

Reference artwork: `public/art/interface/painted-reference.png`, supplied by the project owner. No article or creature facts were imported from the visual mockups.
