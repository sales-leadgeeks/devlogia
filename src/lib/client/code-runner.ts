import { SANDBOX_PATH } from "@/lib/security/headers";

export type CodeLog = { readonly type: "log" | "warn" | "error"; readonly text: string };
export type CodeResult = { readonly logs: readonly CodeLog[]; readonly error: string | null; readonly durationMs: number };

type SandboxMessage = { id?: unknown } & Partial<CodeResult>;

/** The sandbox stops code after three seconds. This catches a sandbox that never answers. */
const GIVE_UP_MS = 8000;

/** Runs code in a frame without any access to this site. Every run gets a new frame. */
export function runInSandbox(code: string): Promise<CodeResult> {
  return new Promise((resolve) => {
    const id = crypto.randomUUID();
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("aria-hidden", "true");
    frame.title = "Code sandbox";
    frame.tabIndex = -1;
    frame.style.display = "none";
    frame.src = SANDBOX_PATH;

    const finish = (result: CodeResult) => {
      clearTimeout(timer);
      window.removeEventListener("message", receive);
      frame.remove();
      resolve(result);
    };
    const receive = ({ source, data }: MessageEvent<SandboxMessage | null>) => {
      // The frame has an opaque origin, so the window is the only thing that identifies it.
      if (source !== frame.contentWindow || !data) {
        return;
      }
      if (data.id === "ready") {
        frame.contentWindow?.postMessage({ id, code }, "*");
      } else if (data.id === id) {
        finish({ logs: data.logs ?? [], error: data.error ?? null, durationMs: data.durationMs ?? 0 });
      }
    };
    const timer = setTimeout(
      () => finish({ logs: [], error: "The sandbox did not answer. Reload the page and try again.", durationMs: 0 }),
      GIVE_UP_MS,
    );
    window.addEventListener("message", receive);
    document.body.append(frame);
  });
}
