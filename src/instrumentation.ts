import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startServer } = await import("@/lib/server-start");
    await startServer();
  }
}

/** Errors while a page is rendered. API routes handle theirs in lib/api/handler.ts. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logRenderError } = await import("@/lib/server-start");
    logRenderError(error, request, context.routePath);
  }
};
