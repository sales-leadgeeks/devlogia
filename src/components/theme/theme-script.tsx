import { THEME_SCRIPT } from "@/lib/security/headers";

/** A plain inline script, because it has to run before the browser paints anything. */
export function ThemeScript() {
  return <script id="theme-initializer" dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />;
}
