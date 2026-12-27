import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";

import { JsonLd } from "@/components/json-ld";

it("a title cannot end the script element", () => {
  const headline = "</script><script>alert(1)</script><!--";
  const html = renderToStaticMarkup(<JsonLd data={{ headline }} />);
  expect(html.match(/<\/script>/gi)).toHaveLength(1);
  const json = html.replace(/^<script[^>]*>/i, "").replace(/<\/script>$/i, "");
  expect(JSON.parse(json)).toEqual({ headline });
});
