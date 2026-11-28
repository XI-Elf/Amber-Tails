import { useEffect, useRef } from "react";

// Cloudflare Turnstile widget. Renders nothing until VITE_TURNSTILE_SITE_KEY is set.
export const TURNSTILE_SITE_KEY: string = import.meta.env.VITE_TURNSTILE_SITE_KEY || "";
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | null = null;

function load() {
  if ((window as any).turnstile) return Promise.resolve();
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT; s.async = true; s.onload = () => resolve(); s.onerror = () => { loading = null; reject(new Error("captcha")); };
    document.head.appendChild(s);
  });
  return loading;
}

export function Turnstile({ onToken, resetKey }: { onToken: (t: string) => void; resetKey: number }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!TURNSTILE_SITE_KEY || !box.current) return;
    let id: string | undefined; let alive = true;
    onToken("");
    load().then(() => {
      if (!alive || !box.current) return;
      id = (window as any).turnstile.render(box.current, {
        sitekey: TURNSTILE_SITE_KEY, language: "ru",
        callback: (t: string) => onToken(t),
        "expired-callback": () => onToken(""), "error-callback": () => onToken(""),
      });
    }).catch(() => onToken(""));
    return () => { alive = false; if (id) (window as any).turnstile?.remove(id); };
  }, [resetKey]);
  return TURNSTILE_SITE_KEY ? <div ref={box} className="captcha" /> : null;
}
