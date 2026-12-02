// Amber Tails — the living landscape: hex geometry, how cities change the land around them,
// terra incognita that heroes open up, and road planning over the current land.
// Pure functions over the generated map (world_data.ts); world.ts glues them to the shared world state.
import { KNOWN0, MAP_H, MAP_W, TERRAIN, TERRAINS } from "./world_data.js";

// ---------- hex geometry: pointy-top hexes, odd-r offset coordinates (odd rows shifted half a cell east) ----------
export const HEX_ROW = Math.sqrt(3) / 2; // vertical distance between rows when a hex is 1 wide
const toAxial = (x: number, y: number): [number, number] => [x - (y - (y & 1)) / 2, y];
const fromAxial = (q: number, r: number): [number, number] => [q + (r - (r & 1)) / 2, r];
export function hexDist(x1: number, y1: number, x2: number, y2: number) {
  const [q1, r1] = toAxial(x1, y1), [q2, r2] = toAxial(x2, y2);
  return (Math.abs(q1 - q2) + Math.abs(q1 + r1 - q2 - r2) + Math.abs(r1 - r2)) / 2;
}
/** road path letters: r east, l west, e north-east, q north-west, c south-east, z south-west */
export const HEX_DIRS: Record<string, [number, number]> = { r: [1, 0], l: [-1, 0], e: [1, -1], q: [0, -1], c: [0, 1], z: [-1, 1] };
export function stepHex(x: number, y: number, ch: string): [number, number] {
  const [q, r] = toAxial(x, y), d = HEX_DIRS[ch] ?? [0, 0];
  return fromAxial(q + d[0], r + d[1]);
}
export function hexNeighbors(x: number, y: number): [number, number, string][] {
  const out: [number, number, string][] = [];
  for (const ch of Object.keys(HEX_DIRS)) {
    const [nx, ny] = stepHex(x, y, ch);
    if (nx >= 0 && nx < MAP_W && ny >= 0 && ny < MAP_H) out.push([nx, ny, ch]);
  }
  return out;
}

// ---------- square-grid adjacency for the square-cell map presentation ----------
// Order is stable (north, east, south, west); diagonal cells do not share an edge.
export function squareNeighbors(x: number, y: number): [number, number, string][] {
  const dirs: [number, number, string][] = [[0, -1, "n"], [1, 0, "e"], [0, 1, "s"], [-1, 0, "w"]];
  return dirs
    .map(([dx, dy, dir]) => [x + dx, y + dy, dir] as [number, number, string])
    .filter(([nx, ny]) => nx >= 0 && nx < MAP_W && ny >= 0 && ny < MAP_H);
}
/** centre of a hex in map units (a hex is 1 wide) */
export const hexCenter = (x: number, y: number): [number, number] => [x + 0.5 + (y & 1) * 0.5, y * HEX_ROW + 1 / Math.sqrt(3)];
/** a cell nearest to a point given in cell coordinates (labels) */
export const cellAt = (x: number, y: number): [number, number] => { const ry = Math.round(y); return [Math.round(x - 0.5 * (ry & 1)), ry]; };
export const cellIndex = (x: number, y: number) => y * MAP_W + x;
export const baseTerrain = (x: number, y: number) => TERRAINS[TERRAIN[y]?.[x] ?? TERRAINS.indexOf("SKY")];

// ---------- what cities make of the land ----------
/** Land types that only cities create, on top of the wild terrain. */
export const MADE_TERRAINS = ["SUBURB", "FIELDS", "CLEARING", "QUARRY", "JUNKYARD", "MOORING"] as const;
export const TERRAIN_NAMES: Record<string, string> = {
  SKY: "открытое небо Пучины", STORM: "грозовая стена", FLOATING_ROCK: "парящие скалы", CLIFF: "кромка Срыва", MOUNTAINS: "грозовые горы",
  HILLS: "каменистые холмы", PUMICE: "пемзовая пустошь", HEATH: "вересковая пустошь", FOREST: "смоляной лес", DARK_FOREST: "чёрная чаща",
  SWAMP: "ржавая трясина", MIST: "туманная низина", RIVER: "река", FALLS: "водопад в Пучину", LAKE: "озеро", WRECKS: "обломки упавших кораблей",
  SUBURB: "слободы", FIELDS: "огороды и выпасы", CLEARING: "вырубки", QUARRY: "карьеры и каменоломни", JUNKYARD: "утильные пустыри",
  MOORING: "причальные скалы", UNKNOWN: "неизведанные земли",
};
/** Travel modifiers of a cell: transport (speed) and safety, added to the city's own values. */
export const TERRAIN_FX: Record<string, [number, number]> = {
  SUBURB: [0.15, 0.04], FIELDS: [0.08, 0.02], CLEARING: [0.03, 0], MOORING: [0.1, 0.02], JUNKYARD: [0, -0.02], QUARRY: [0, 0],
  DARK_FOREST: [-0.08, -0.03], SWAMP: [-0.12, -0.02], MIST: [-0.05, -0.03], MOUNTAINS: [-0.12, -0.01], HILLS: [-0.04, 0],
  RIVER: [-0.08, 0], WRECKS: [-0.05, -0.04], STORM: [-0.2, -0.05],
};
/** Development (0..100) at which a cell turns into made land, and at which it is built up. */
export const DEV_USED = 35, DEV_BUILT = 70, DEV_SKY = 60;
export const DEV_GROW_PER_HOUR = 2, DEV_DECAY_PER_HOUR = 1;
/** Rings of built-up land (suburbs) around a city of a size: villages have none, the largest cities two. */
export const suburbRing = (size: number) => (size >= 7 ? 2 : size >= 4 ? 1 : 0);

export interface Developer { id: number; x: number; y: number; size: number; radius: number; junk: boolean }
/** Target development of every cell: the strongest pull of any city within its terrain radius (The Tale: TERRAIN_RADIUS). */
export function devTargets(cities: Developer[], isKnown: (i: number) => boolean): { target: Map<number, number>; by: Map<number, number> } {
  const target = new Map<number, number>(), by = new Map<number, number>();
  for (const c of cities) {
    // The Tale's TERRAIN_RADIUS grows with culture too and gets huge for big cities; land use stays closer to home
    const r = Math.max(1, Math.min(c.radius, 1.5 + 0.45 * c.size)), strength = 0.55 + 0.45 * Math.min(10, c.size) / 10, ring = suburbRing(c.size);
    const R = Math.ceil(r);
    for (let y = Math.max(0, c.y - R); y <= Math.min(MAP_H - 1, c.y + R); y++)
      for (let x = Math.max(0, c.x - R - 1); x <= Math.min(MAP_W - 1, c.x + R + 1); x++) {
        const d = hexDist(c.x, c.y, x, y);
        if (d === 0 || d > r) continue;
        const i = cellIndex(x, y);
        if (!isKnown(i)) continue;
        const t = baseTerrain(x, y);
        if ((t === "SKY" || t === "STORM") && d > ring + 1) continue; // moorings only right next to a city
        const v = Math.round(100 * strength * Math.min(1, 1.25 * (1 - d / (r + 1))));
        if (v > (target.get(i) ?? 0)) { target.set(i, v); by.set(i, c.id); }
      }
  }
  return { target, by };
}

/** What a cell looks like now: wild terrain changed by the development a city brought to it. */
export function madeTerrain(base: string, dev: number, dev_by: Developer | undefined, x: number, y: number): string {
  if (!dev_by || dev < DEV_USED) return base;
  const built = dev >= DEV_BUILT && hexDist(dev_by.x, dev_by.y, x, y) <= suburbRing(dev_by.size);
  switch (base) {
    case "SKY": return dev >= DEV_SKY ? "MOORING" : base;
    case "FLOATING_ROCK": return built ? "SUBURB" : base;
    case "STORM": case "CLIFF": case "FALLS": case "RIVER": case "LAKE": return base;
    case "MOUNTAINS": return dev >= 50 ? "QUARRY" : base;
    case "PUMICE": return built ? "SUBURB" : "QUARRY";
    case "WRECKS": return built ? "SUBURB" : "JUNKYARD";
    case "FOREST": case "DARK_FOREST": return built ? "SUBURB" : dev >= 50 ? "CLEARING" : base; // forests hold out longer
    case "SWAMP": case "MIST": return built ? "SUBURB" : dev >= 55 ? "FIELDS" : base;
    default: return built ? "SUBURB" : dev_by.junk ? "JUNKYARD" : "FIELDS";
  }
}

// ---------- terra incognita ----------
export const knownAtStart = (i: number) => {
  const x = i % MAP_W, y = Math.floor(i / MAP_W);
  return x >= KNOWN0[0] && x < KNOWN0[2] && y >= KNOWN0[1] && y < KNOWN0[3];
};
/** Exploration points a city needs to open the next cell; grows slowly with the size of the known world. */
export const exploreCost = (opened: number) => 40 + 5 * Math.floor(opened / 25);
/** Exploration points from a political action (a quest or a card) for a city. */
export const explorePoints = (power: number) => Math.min(5, Math.max(1, Math.round(Math.abs(power) / 150)));
const hash = (x: number, y: number) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000;
/** The unknown cell an expedition from (cx, cy) opens next: the nearest one bordering the known world. */
export function nextFrontier(cx: number, cy: number, isKnown: (i: number) => boolean): number | null {
  let best: number | null = null, bd = Infinity;
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const i = cellIndex(x, y);
    if (isKnown(i)) continue;
    if (!hexNeighbors(x, y).some(([nx, ny]) => isKnown(cellIndex(nx, ny)))) continue;
    const d = hexDist(cx, cy, x, y) + hash(x, y) / 2000;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// ---------- roads over the current land ----------
export const ROAD_COST: Record<string, number> = {
  SKY: 3, STORM: 25, FLOATING_ROCK: 2, CLIFF: 5, MOUNTAINS: 7, HILLS: 2, PUMICE: 1.5, HEATH: 1, FOREST: 1.6, DARK_FOREST: 2.6,
  SWAMP: 2.6, MIST: 1.6, RIVER: 4, FALLS: 12, LAKE: 30, WRECKS: 2.2,
  SUBURB: 0.8, FIELDS: 0.9, CLEARING: 1.2, QUARRY: 1.5, JUNKYARD: 1.4, MOORING: 1.5,
};
/** Cheapest path between two cells over known land, as road letters; null if there is none. */
export function planPath(from: [number, number], to: [number, number], terrainAt: (x: number, y: number) => string,
  blocked: (x: number, y: number) => boolean): string | null {
  const [sx, sy] = from, [gx, gy] = to;
  const best = new Map<number, number>([[cellIndex(sx, sy), 0]]), prev = new Map<number, [number, string]>();
  const heap: [number, number, number][] = [[0, sx, sy]];
  const push = (e: [number, number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [d, x, y] = pop();
    if (x === gx && y === gy) break;
    if (d > (best.get(cellIndex(x, y)) ?? Infinity)) continue;
    for (const [nx, ny, ch] of hexNeighbors(x, y)) {
      if (!(nx === gx && ny === gy) && blocked(nx, ny)) continue;
      const nd = d + (ROAD_COST[terrainAt(nx, ny)] ?? 3);
      const k = cellIndex(nx, ny);
      if (nd < (best.get(k) ?? Infinity)) { best.set(k, nd); prev.set(k, [cellIndex(x, y), ch]); push([nd, nx, ny]); }
    }
  }
  if (!prev.has(cellIndex(gx, gy))) return null;
  let s = "", cur = cellIndex(gx, gy);
  while (cur !== cellIndex(sx, sy)) { const [p, ch] = prev.get(cur)!; s = ch + s; cur = p; }
  return s;
}

// ---------- every hex has its own name and a line about it ----------
const PLACE_NOUNS: Record<string, string[]> = {
  HEATH: ["Пустошь", "Луговина", "Вересковая плешь", "Ложбина", "Пригорок", "Выгон", "Межа"],
  HILLS: ["Холм", "Увал", "Горбыль", "Каменная гряда", "Седловина", "Курган"],
  MOUNTAINS: ["Пик", "Перевал", "Зубец", "Утёс", "Ледник", "Круча"],
  PUMICE: ["Пемзовое поле", "Лёгкая россыпь", "Плешь", "Карьерная яма", "Пемзовый бугор"],
  FOREST: ["Бор", "Роща", "Смоляная чаща", "Подлесок", "Опушка", "Перелесок"],
  DARK_FOREST: ["Чащоба", "Буреломь", "Глушь", "Дебри", "Тёмный ельник"],
  SWAMP: ["Топь", "Зыбун", "Трясина", "Ржавая мочажина", "Кочкарник"],
  MIST: ["Туманная низина", "Марь", "Лощина", "Молочная падь"],
  RIVER: ["Плёс", "Перекат", "Брод", "Излучина", "Затон"],
  FALLS: ["Водопад"],
  LAKE: ["Заводь", "Омут", "Плёс", "Тихая вода"],
  WRECKS: ["Обломки", "Корабельный остов", "Свалка килей", "Ржавый борт"],
  CLIFF: ["Кромка", "Уступ", "Обрыв", "Карниз"],
  FLOATING_ROCK: ["Летучая скала", "Парящий камень", "Островок", "Небесная глыба"],
  SKY: ["Воздушный простор", "Ветряной коридор", "Облачная отмель", "Пустой небосклон"],
  STORM: ["Грозовой клубок", "Громовая пасть", "Бурелом туч"],
};
const NAME_TAILS = [
  "Кривого Пня", "Старого Котла", "Хромого Ветра", "Трёх Должников", "Пьяного Флюгера", "Забытой Пошлины", "Сломанного Киля",
  "Ворчливой Совы", "Сухой Ложки", "Медного Гвоздя", "Тихого Писаря", "Бородатого Камня", "Последней Заплатки", "Сорванной Шляпы",
  "Кислого Мёда", "Глухого Колокола", "Дырявого Паруса", "Сонного Громовика", "Рыжей Ржавчины", "Чужого Сапога", "Ленивой Пемзы",
  "Пустого Кошеля", "Бегущей Смолы", "Шептуньи", "Косого Причала", "Одноглазой Козы", "Мокрой Справки", "Летучей Подковы",
  "Вечного Ремонта", "Свистящей Трубы", "Седого Туманника", "Беглого Котла", "Солёной Кочки", "Каменного Деда", "Жестяного Сверчка",
  "Невозвратного Займа", "Кислой Капусты", "Тёплого Пепла", "Звонкой Цепи", "Сердитого Ежа",
];
const hash2 = (x: number, y: number, k: number) => (((x * 73856093) ^ (y * 19349663) ^ (k * 83492791)) >>> 0);
/** A name of its own for every hex, stable for its wild terrain (players may rename it through the Book of Fates). */
export function hexName(x: number, y: number): string {
  const nouns = PLACE_NOUNS[baseTerrain(x, y)] ?? PLACE_NOUNS.HEATH;
  return `${nouns[hash2(x, y, 1) % nouns.length]} ${NAME_TAILS[hash2(x, y, 2) % NAME_TAILS.length]}`;
}
/** One line about what a hex is like. */
export const TERRAIN_DESC: Record<string, string> = {
  HEATH: "Открытая пустошь: идти легко, прятаться негде.", HILLS: "Каменистые холмы немного замедляют путь.",
  MOUNTAINS: "Грозовые горы: дорога тяжёлая, зато сюда редко забредают чужие.", PUMICE: "Пемза под ногами норовит улететь вместе с путником.",
  FOREST: "Смоляной лес: путь медленнее, воздух липкий.", DARK_FOREST: "Чёрная чаща: тропы путаются, и из темноты нападают чаще.",
  SWAMP: "Ржавая трясина сильно замедляет путь.", MIST: "В тумане легко заблудиться и наткнуться на засаду.",
  RIVER: "Через реку переходят вброд, и это медленно.", FALLS: "Водопад в Пучину: дальше пути нет.", LAKE: "Озеро: дороги его обходят.",
  WRECKS: "Обломки упавших кораблей. Среди них живёт всякое.", CLIFF: "Кромка Великого Срыва.",
  FLOATING_ROCK: "Летучая скала, до неё добираются по воздушным путям.", SKY: "Открытое небо Пучины: путь только по воздуху.",
  STORM: "Грозовая стена: воздушные пути здесь опасны.",
  SUBURB: "Слободы: людно, безопасно и быстро.", FIELDS: "Огороды и выпасы: хорошие тропы и редкие разбойники.",
  CLEARING: "Вырубки на месте леса.", QUARRY: "Карьеры и каменоломни.", JUNKYARD: "Утильные пустыри: под ногами железо, в железе кто-то шевелится.",
  MOORING: "Причальные скалы, к которым швартуют корабли.", UNKNOWN: "Неизведанная земля. Её откроют задания героев или экспедиция из Книги Судеб.",
};
/** Expeditions: how far beyond the known world a target may lie, and how many cells one may open at most. */
export const EXPEDITION_REACH = 6, EXPEDITION_MAX_CELLS = 8;
/** Cells on a straight hex line from a to b (inclusive). */
export function hexLine(a: [number, number], b: [number, number]): [number, number][] {
  const [q1, r1] = toAxial(...a), [q2, r2] = toAxial(...b);
  const n = Math.max(1, hexDist(a[0], a[1], b[0], b[1]));
  const out: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const q = q1 + (q2 - q1) * t + 1e-6, r = r1 + (r2 - r1) * t + 1e-6, s = -q - r;
    let rq = Math.round(q), rr = Math.round(r);
    const rs = Math.round(s), dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
    if (dq > dr && dq > ds) rq = -rr - rs; else if (dr > ds) rr = -rq - rs;
    const c = fromAxial(rq, rr);
    if (!out.length || out[out.length - 1][0] !== c[0] || out[out.length - 1][1] !== c[1]) out.push(c);
  }
  return out;
}
/** The known cell nearest to a cell (for expeditions), and its distance. */
export function nearestKnown(x: number, y: number, isKnown: (i: number) => boolean): { cell: [number, number]; dist: number } | null {
  let best: [number, number] | null = null, bd = Infinity;
  for (let yy = 0; yy < MAP_H; yy++) for (let xx = 0; xx < MAP_W; xx++) {
    if (!isKnown(cellIndex(xx, yy))) continue;
    const d = hexDist(x, y, xx, yy);
    if (d < bd) { bd = d; best = [xx, yy]; }
  }
  return best ? { cell: best, dist: bd } : null;
}
