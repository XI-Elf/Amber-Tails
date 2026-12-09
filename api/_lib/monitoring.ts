// Optional server-side error monitoring (Sentry) for the Vercel Functions in api/.
// Off unless SENTRY_DSN is set: then the SDK is never even loaded.
type Handler = (req: any, res: any) => unknown;
type Sentry = typeof import("@sentry/node");

const DSN = process.env.SENTRY_DSN || "";
let sdk: Promise<Sentry | null> | null = null;

function load(): Promise<Sentry | null> {
  if (!DSN) return Promise.resolve(null);
  sdk ??= import("@sentry/node")
    .then((Sentry) => {
      Sentry.init({
        dsn: DSN,
        environment: process.env.SENTRY_ENVIRONMENT || process.env.VERCEL_ENV || "development",
        release: process.env.VERCEL_GIT_COMMIT_SHA || undefined,
        // errors only: no tracing or replay; no user info, cookies, headers, bodies or local variables
        // (auth tokens travel in headers and hero state in bodies)
        dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, stackFrameVariables: false },
        tracesSampleRate: 0,
      });
      return Sentry;
    })
    .catch(() => null);
  return sdk;
}

/** Reports an error to Sentry and waits briefly so it leaves before the function freezes. No-op when off. */
export async function reportServerError(error: unknown, context?: Record<string, unknown>) {
  const Sentry = await load();
  if (!Sentry) return;
  Sentry.captureException(error, context ? { extra: context } : undefined);
  await Sentry.flush(2000).catch(() => false);
}

/** Wraps a handler: an uncaught error is reported and answered with a plain 500 instead of a crashed function. */
export function withMonitoring(name: string, handler: Handler): Handler {
  return async (req, res) => {
    try {
      return await handler(req, res);
    } catch (error) {
      await reportServerError(error, { function: name, method: req?.method, action: typeof req?.body === "object" ? req.body?.action ?? req.body?.op : undefined });
      if (!res.headersSent) return res.status(500).json({ error: "Ошибка сервера" });
      throw error;
    }
  };
}
