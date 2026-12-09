// Loaded only when monitoring is on (see monitoring.ts). Named imports keep the chunk small:
// no tracing, replay or feedback code ends up in it.
import { captureException, init } from "@sentry/react";

export function start(dsn: string) {
  init({
    dsn,
    environment: import.meta.env.VITE_SENTRY_ENVIRONMENT || import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE || undefined,
    // errors only: no tracing or replay; no user info, cookies, headers, bodies or local variables
    // (auth tokens travel in headers and hero state in bodies)
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false },
    tracesSampleRate: 0,
  });
}

export { captureException };
