import { notFound } from "next/navigation";

/** Unknown addresses under /admin keep the navigation of the console. */
export default function MissingConsolePage() {
  notFound();
}
