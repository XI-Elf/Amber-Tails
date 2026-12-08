// Decorative building blocks of the "parchment & dusk" look: section icons, shield badges,
// chapter headings and a procedurally drawn dusk landscape. All artwork here is original SVG.
import { useMemo, type ReactNode } from "react";

/* ---------- section icons: small filled silhouettes, 24×24, currentColor ---------- */
export const ICONS: Record<string, ReactNode> = {
  // hooded wanderer
  hero: <path d="M12 2c-3.2 0-5.4 2.6-5.4 6.1 0 1.6.5 3 1.3 4.1L4 22h16l-3.9-9.8c.8-1.1 1.3-2.5 1.3-4.1C17.4 4.6 15.2 2 12 2Zm0 4.2c1.3 0 2.2 1.1 2.2 2.6S13.3 11.4 12 11.4 9.8 10.3 9.8 8.8 10.7 6.2 12 6.2Z" />,
  // peak, sun and a crooked tower
  world: <><circle cx="16.5" cy="6" r="2.6" /><path d="M1 21 8.5 7.5l3.2 5.3 2-2.9L23 21Z" /><path d="M4.2 21v-6.5l1.3-1.4 1.3 1.4V21Z" /></>,
  // horned beast skull
  mobs: <path d="M3 3c.6 3 2 4.6 4 5.2C6.4 9.2 6 10.5 6 12c0 2.6 1.4 4.6 3 5.6V21h6v-3.4c1.6-1 3-3 3-5.6 0-1.5-.4-2.8-1-3.8 2-.6 3.4-2.2 4-5.2-1.8 1.3-3.6 1.8-5.4 1.5C14.4 4.5 13.3 4 12 4s-2.4.5-3.6 1.5C6.6 5.8 4.8 5.3 3 3Zm6.2 8.4a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm5.6 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8ZM11 17h2v2h-2Z" />,
  // blade with guard
  artifacts: <path d="M19.5 2 21 3.5l-9.6 11.2 1.5 1.5-1.4 1.4-1.6-1.2-3.6 3.6.4 1.3-1.3 1.2L2.7 20l-.7-2.7 1.2-1.3 1.3.4 3.6-3.6-1.2-1.6 1.4-1.4 1.5 1.5Z" />,
  // paw print
  companions: <><ellipse cx="6" cy="9.5" rx="2" ry="2.6" /><ellipse cx="10" cy="5.6" rx="2" ry="2.6" /><ellipse cx="14.6" cy="5.6" rx="2" ry="2.6" /><ellipse cx="18.4" cy="9.6" rx="2" ry="2.6" /><path d="M12.3 11c3 0 6 4.4 6 7.2 0 2-1.6 2.8-3.2 2.8-1.2 0-1.8-.6-2.8-.6s-1.6.6-2.8.6c-1.6 0-3.2-.8-3.2-2.8 0-2.8 3-7.2 6-7.2Z" /></>,
  // flame
  abilities: <path d="M12.6 2c.4 3.3 4.9 5.6 4.9 11 0 4.2-2.6 8-5.5 8-3.4 0-5.9-3-5.9-6.6 0-3 1.6-4.8 3-6 .1 1.8.8 3.2 2 3.8-.6-3.6.2-7.2 1.5-10.2Zm-.4 11.8c-1.4 1.2-2.2 2.4-2.2 3.8 0 1.4.9 2.4 2 2.4s2-1 2-2.4c0-1.5-.7-2.6-1.8-3.8Z" />,
  // two fanned cards
  cards: <><path d="M3.2 6.6 9.8 4l5 13-6.6 2.6Z" /><path d="M11.6 3h7.2v15h-3.1l-4.1-10.6Z" opacity=".55" /></>,
  // open book
  collection: <path d="M2 5c3.4-.8 6.6-.4 9 1.4V20c-2.4-1.4-5.6-1.8-9-1.2Zm20 0v13.8c-3.4-.6-6.6-.2-9 1.2V6.4c2.4-1.8 5.6-2.2 9-1.4Z" />,
  // two crossed blades
  arena: <path d="M3 2l7.6 7.6-1.4 1.4L3.5 5.3V2Zm18 0v3.3L8.4 17.9l1.5 1.5-1.4 1.4-1.7-1.3-2.7 2.7.3 1.2-1.2 1.2L1.8 22l-.6-1.6 1.2-1.2 1.2.3 2.7-2.7-1.3-1.7 1.4-1.4 1.5 1.5L20 2Zm-6 12.4 1.4-1.4 3 3 1.5-1.5 1.4 1.4-1.3 1.7 2.7 2.7 1.2-.3 1.2 1.2-.6 1.6-1.6-.6-1.2-1.2.3-1.2-2.7-2.7-1.7 1.3-1.4-1.4 1.5-1.5Z" />,
  // laurel crown
  top: <path d="M3 8l4.2 3.4L12 4l4.8 7.4L21 8l-1.8 10H4.8Zm1.8 11.4h14.4V21H4.8Z" />,
  // diary scroll with a folded corner
  diary: <path d="M6 3h12a3 3 0 0 1 3 3h-3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3h3V6a3 3 0 0 1 3-3Zm3 5v1.6h6V8Zm0 3.4V13h6v-1.6Zm0 3.4v1.6h4v-1.6Z" />,
  newspaper: <><path d="M3 3h16v16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm3 3v3h10V6Zm0 5v1h10v-1Zm0 3v1h6v-1Zm0 3v1h10v-1Z" /><path d="M19 7h2v12a2 2 0 0 1-2 2Z" /></>,
  moderation: <path d="M12 2 4 5v7c0 5 3.2 8.1 8 10 4.8-1.9 8-5 8-10V5Zm-1 5h2v7h-2Zm0 9h2v2h-2Z" />,
  // key
  account: <path d="M8 3a5 5 0 0 1 4.8 6.4L22 18.6V22h-3.4v-2.2h-2.2v-2.2h-2.2l-2.6-2.6A5 5 0 1 1 8 3Zm-.6 3.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6Z" />,
  // scroll
  about: <path d="M6 3h12a3 3 0 0 1 3 3h-3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3h3V6a3 3 0 0 1 3-3Zm3 5v1.6h6V8Zm0 3.4V13h6v-1.6Zm0 3.4v1.6h4v-1.6Z" />,
  exit: <path d="M4 3h10v4h-2V5H6v14h6v-2h2v4H4Zm12.6 4.4L21.2 12l-4.6 4.6-1.4-1.4 2.2-2.2H9v-2h8.4l-2.2-2.2Z" />,
};
export function Icon({ name, size = 22 }: { name: string; size?: number }) {
  return <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden>{ICONS[name] ?? ICONS.about}</svg>;
}

/* ---------- shield / hexagon stat badge ---------- */
export function Badge({ label, value, tone, shape = "shield", title }: { label: string; value: ReactNode; tone?: "dark" | "amber" | "teal" | "rust"; shape?: "shield" | "hex"; title?: string }) {
  return (
    <div className={`badge ${shape}${tone ? ` ${tone}` : ""}`} title={title}>
      <span className="badge-label">{label}</span>
      <span className="badge-value">{value}</span>
    </div>
  );
}

/* ---------- editorial chapter heading: big numeral, condensed title, italic lead ---------- */
export function Chapter({ num, kicker, title, lead, children }: { num: number; kicker?: string; title: ReactNode; lead?: ReactNode; children?: ReactNode }) {
  return (
    <header className="chapter">
      <span className="chapter-num" aria-hidden>{String(num).padStart(2, "0")}</span>
      <div className="chapter-text">
        {kicker && <p className="chapter-kicker">{kicker}</p>}
        <h2 className="chapter-title">{title}</h2>
        {lead && <p className="chapter-lead">{lead}</p>}
      </div>
      {children && <div className="chapter-side">{children}</div>}
    </header>
  );
}

/* ---------- procedural dusk landscape (poster-style silhouettes) ---------- */
type Palette = { sky: [string, string, string]; sun: string; haze: string; layers: string[] };
const PALETTES: Record<string, Palette> = {
  amber: { sky: ["#f2d79b", "#d99b4a", "#8d4a2e"], sun: "#fbefcf", haze: "#e6b779", layers: ["#b56a3c", "#7e4a35", "#4c3630", "#2a2124"] },
  teal: { sky: ["#d8e2c8", "#7fa59a", "#2f5752"], sun: "#f4efd9", haze: "#a9c2b2", layers: ["#5f8a82", "#3e6660", "#27443f", "#16282a"] },
  rust: { sky: ["#f0c49a", "#b8553a", "#4a2326"], sun: "#ffe6bf", haze: "#e09a72", layers: ["#93422f", "#6a2f2a", "#41201f", "#211416"] },
  slate: { sky: ["#d9d4c4", "#8b97a0", "#3b4a55"], sun: "#f3ecd8", haze: "#b5b8b2", layers: ["#6d7a83", "#4e5b64", "#323e46", "#1c252b"] },
};
function rng(seed: number) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

export function DuskScene({ palette = "amber", seed = 7, figure = true, className, align = "xMidYMid" }: { palette?: keyof typeof PALETTES; seed?: number; figure?: boolean; className?: string; align?: "xMidYMid" | "xMidYMax" }) {
  const p = PALETTES[palette];
  const id = `dusk-${palette}-${seed}`;
  const shapes = useMemo(() => {
    const r = rng(seed);
    const W = 600, H = 400;
    const ridge = (base: number, amp: number, step: number) => {
      let d = `M0 ${H} L0 ${base}`;
      for (let x = 0; x <= W; x += step) d += ` L${x} ${base - r() * amp}`;
      return d + ` L${W} ${H}Z`;
    };
    const pines = (base: number, n: number, hMin: number, hMax: number) => {
      let d = "";
      for (let i = 0; i < n; i++) {
        const x = r() * W, h = hMin + r() * (hMax - hMin), w = h * 0.32;
        d += `M${x} ${base - h} L${x + w} ${base} L${x - w} ${base}Z `;
      }
      return d;
    };
    // a lopsided spire with pipes and a bulb: the "junk biopunk" landmark on the far ridge
    const tx = 120 + r() * 360, ty = 230;
    const tower = `M${tx - 6} ${ty} L${tx - 4} ${ty - 70} L${tx + 3} ${ty - 78} L${tx + 7} ${ty - 66} L${tx + 8} ${ty}Z M${tx + 7} ${ty - 40} h18 v4 h-14 v26 h-4Z`;
    return {
      peak: `M60 ${H} L250 ${150 + r() * 20} L300 ${118 + r() * 14} L350 ${170} L420 ${140 + r() * 20} L580 ${H}Z`,
      r1: ridge(250, 50, 40), r2: ridge(300, 40, 30), r3: ridge(345, 30, 24),
      pines1: pines(300, 26, 26, 54), pines2: pines(350, 18, 40, 80), tower, tx, ty,
      birds: Array.from({ length: 5 }, () => [80 + r() * 440, 60 + r() * 90]),
    };
  }, [seed]);
  return (
    <svg className={`dusk ${className ?? ""}`} viewBox="0 0 600 400" preserveAspectRatio={`${align} slice`} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={p.sky[0]} /><stop offset=".55" stopColor={p.sky[1]} /><stop offset="1" stopColor={p.sky[2]} />
        </linearGradient>
      </defs>
      <rect width="600" height="400" fill={`url(#${id})`} />
      <circle cx="330" cy="110" r="66" fill={p.sun} opacity=".9" />
      <path d={shapes.peak} fill={p.haze} />
      <path d={shapes.r1} fill={p.layers[0]} />
      <path d={shapes.tower} fill={p.layers[1]} />
      <circle cx={shapes.tx + 1} cy={shapes.ty - 84} r="7" fill={p.layers[1]} />
      <circle cx={shapes.tx + 1} cy={shapes.ty - 84} r="2.4" fill={p.sun} />
      <path d={shapes.pines1} fill={p.layers[1]} />
      <path d={shapes.r2} fill={p.layers[1]} />
      <path d={shapes.pines2} fill={p.layers[2]} />
      <path d={shapes.r3} fill={p.layers[2]} />
      {figure && (
        <g fill={p.layers[3]}>
          <path d="M250 400 L262 352 L300 340 L344 350 L356 400Z" />
          {/* wanderer with a cloak and a stick */}
          <path d="M300 286c-5 0-8 4-8 9 0 3 1 5 3 6l-9 25 6 1-3 15h7l3-12 3 12h7l-2-15 7-2-8-24c2-1 3-3 3-6 0-5-3-9-8-9Z" />
          <path d="M313 300 l14 46 -2.6 .8 -14 -46Z" />
        </g>
      )}
      <g fill="none" stroke={p.layers[2]} strokeWidth="1.6" strokeLinecap="round">
        {shapes.birds.map(([x, y], i) => <path key={i} d={`M${x - 6} ${y} q3 -4 6 0 q3 -4 6 0`} />)}
      </g>
    </svg>
  );
}
