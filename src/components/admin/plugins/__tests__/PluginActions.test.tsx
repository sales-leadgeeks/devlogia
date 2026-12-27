import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { PluginActions } from "@/components/admin/plugins/PluginActions";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const plugin = {
  id: "p1",
  name: "Charts",
  version: "1.0.0",
  summary: null,
  websiteUrl: null,
  repositoryUrl: null,
  visibility: "PUBLIC" as const,
  publisherTenantId: null,
  price: { cents: 1_250, currency: "usd" },
  isInstalled: false,
  canInstall: false,
};
let request: ReturnType<typeof vi.fn>;

beforeEach(() => {
  request = vi.fn(async () => Response.json({ success: true }));
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockReset();
});

const show = (fields: Partial<typeof plugin> = {}, canSell = true) =>
  render(<PluginActions plugin={{ ...plugin, ...fields }} tenantId="t1" organizations={[{ id: "t1", name: "Acme" }]} canSell={canSell} />);
const sent = () => request.mock.calls.map(([url, init]) => [init.method, url, JSON.parse(init.body)]);

test("offers what is possible: buy, use or remove", () => {
  const { unmount } = show();
  expect(screen.getByRole("button", { name: "Buy for $12.50" })).toBeInTheDocument();
  unmount();
  const paid = show({ canInstall: true });
  expect(screen.getByRole("button", { name: "Use it" })).toBeInTheDocument();
  paid.unmount();
  const used = show({ canInstall: true, isInstalled: true });
  expect(screen.getByRole("button", { name: "Remove" })).toBeInTheDocument();
  used.unmount();
  show({}, false);
  expect(screen.getByText("Payments are not set up.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Buy|Price/ })).not.toBeInTheDocument();
});

test("uses a plugin for the chosen organization", async () => {
  show({ canInstall: true });
  await userEvent.click(screen.getByRole("button", { name: "Use it" }));
  await waitFor(() => expect(refresh).toHaveBeenCalled());
  expect(sent()).toEqual([["POST", "/api/plugins/p1/install", { tenantId: "t1" }]]);
});

test("saves a price, refuses nonsense, and an empty amount means free", async () => {
  show();
  await userEvent.click(screen.getByRole("button", { name: "Price of Charts" }));
  const amount = screen.getByLabelText("Amount");
  expect(amount).toHaveValue("12.50");
  await userEvent.clear(amount);
  await userEvent.type(amount, "abc");
  await userEvent.click(screen.getByRole("button", { name: "Save price" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount");
  expect(request).not.toHaveBeenCalled();
  await userEvent.clear(amount);
  await userEvent.type(amount, "20");
  await userEvent.click(screen.getByRole("button", { name: "Save price" }));
  await waitFor(() => expect(sent()).toEqual([["PUT", "/api/plugins/p1/price", { price: { cents: 2_000, currency: "usd" } }]]));

  await userEvent.click(screen.getByRole("button", { name: "Price of Charts" }));
  await userEvent.clear(screen.getByLabelText("Amount"));
  await userEvent.click(screen.getByRole("button", { name: "Save price" }));
  await waitFor(() => expect(sent().at(-1)).toEqual(["PUT", "/api/plugins/p1/price", { price: null }]));
});

test("asks before a plugin is deleted, and shows why it could not be", async () => {
  request.mockImplementation(async () => Response.json({ error: "This plugin was sold.", code: "conflict" }, { status: 409 }));
  show();
  await userEvent.click(screen.getByRole("button", { name: "Delete Charts" }));
  expect(request).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Delete plugin" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("This plugin was sold.");
  expect(refresh).not.toHaveBeenCalled();
});

test("changes the details", async () => {
  show();
  await userEvent.click(screen.getByRole("button", { name: "Change Charts" }));
  await userEvent.selectOptions(screen.getByLabelText("Who sees it"), "PRIVATE");
  await userEvent.selectOptions(screen.getByLabelText("Publisher"), "Acme");
  await userEvent.click(screen.getByRole("button", { name: "Save changes" }));
  await waitFor(() => expect(sent()).toEqual([["PATCH", "/api/plugins/p1", { name: "Charts", version: "1.0.0", summary: null, websiteUrl: null, repositoryUrl: null, visibility: "PRIVATE", publisherTenantId: "t1" }]]));
});

test("says who gets the money when nobody is named as the publisher", async () => {
  const { unmount } = show();
  await userEvent.click(screen.getByRole("button", { name: "Price of Charts" }));
  expect(screen.getByRole("dialog")).toHaveTextContent("this site keeps everything");
  unmount();
  render(<PluginActions plugin={{ ...plugin, publisherTenantId: "t1" }} tenantId="t1" organizations={[{ id: "t1", name: "Acme" }]} canSell />);
  await userEvent.click(screen.getByRole("button", { name: "Price of Charts" }));
  expect(screen.getByRole("dialog")).not.toHaveTextContent("this site keeps everything");
});
