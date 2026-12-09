// Shared rules for refreshing the hero from the server (audit item 2–3):
// a failed refresh is retried after 2 s, 5 s, then every 15 s, and nothing is polled while the tab is hidden.
import { useEffect, useState } from "react";

export const POLL_BACKOFF = [2000, 5000, 15000];

/** Delay before the n-th retry of a failed refresh (n ≥ 1): 2 s, 5 s, then 15 s forever. */
export function pollRetryDelay(n: number) { return POLL_BACKOFF[Math.min(Math.max(n, 1), POLL_BACKOFF.length) - 1]; }

export const pageHidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";

/** true while the tab is visible */
export function usePageVisible() {
  const [visible, setVisible] = useState(() => !pageHidden());
  useEffect(() => {
    const on = () => setVisible(!pageHidden());
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

/** Runs `fn` now if the tab is visible, otherwise once it becomes visible. Returns a cancel function. */
export function whenVisible(fn: () => void): () => void {
  if (!pageHidden()) { fn(); return () => {}; }
  const on = () => { if (pageHidden()) return; document.removeEventListener("visibilitychange", on); fn(); };
  document.addEventListener("visibilitychange", on);
  return () => document.removeEventListener("visibilitychange", on);
}
