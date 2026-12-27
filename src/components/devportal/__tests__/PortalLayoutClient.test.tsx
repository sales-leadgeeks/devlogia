import { render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { DeveloperPortalLayoutClient } from "@/components/devportal/PortalLayoutClient";

let pathname = "/developers";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));

function currentLinks(path: string) {
  pathname = path;
  const { container, unmount } = render(<DeveloperPortalLayoutClient>Text</DeveloperPortalLayoutClient>);
  const navigation = screen.getByRole("navigation", { name: "Developer portal navigation" });
  const links = within(navigation).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"));
  const html = container.innerHTML;
  unmount();
  // The list is there twice, for phones and for larger screens.
  return { links: [...new Set(links)], html };
}

test("marks the current page", () => {
  expect(currentLinks("/developers/playground").links).toEqual(["/developers/playground"]);
});

// Pages that are built ahead know themselves as "/en/…", the browser does not. If the two differ, React throws the page away.
test("is the same for the address on the server and in the browser", () => {
  for (const path of ["/developers", "/developers/playground", "/developers/docs/webhooks"]) {
    expect(currentLinks(`/en${path}`)).toEqual(currentLinks(path));
  }
});
