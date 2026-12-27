import { notFound } from "next/navigation";

import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({ title: "This does not exist" });

/** Unknown addresses under /admin keep the navigation of the console. */
export default function MissingConsolePage() {
  notFound();
}
