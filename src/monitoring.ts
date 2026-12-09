// Optional error monitoring (Sentry). Off unless VITE_SENTRY_DSN is set at build time:
// without it the SDK is not even bundled and nothing leaves the browser.
// With it, the SDK sits in its own chunk that loads after the app has started.
const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;

type Client = typeof import("./sentryClient");
let client: Promise<Client | null> = Promise.resolve(null);

export function initMonitoring() {
  if (!DSN) return;
  client = import("./sentryClient")
    .then((c) => { c.start(DSN); return c; })
    .catch(() => null);
}

/** Reports an error caught by the app itself (error boundary). No-op when monitoring is off. */
export function reportError(error: unknown, context?: Record<string, unknown>) {
  if (!DSN) return;
  void client.then((c) => c?.captureException(error, context ? { extra: context } : undefined));
}
