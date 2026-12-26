import { notFound } from "next/navigation";

/** Addresses that no other route matches, so that they get the page in the right language. */
export default function MissingPage() {
  notFound();
}
