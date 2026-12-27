import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { ConsentBanner } from "@/components/site/ConsentBanner";
import { StatisticsChoice } from "@/components/site/StatisticsChoice";
import { statisticsScript } from "@/lib/visit-statistics";

const script = { service: "Plausible", src: "https://plausible.io/js/script.js", attributes: { "data-domain": "devlogia.test" } };
const loaded = () => document.getElementById("visit-statistics");

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});
afterEach(() => {
  loaded()?.remove();
  vi.unstubAllGlobals();
});

describe("the consent banner", () => {
  test("loads nothing before a yes, and asks only once", async () => {
    const { unmount } = render(<ConsentBanner script={script} />);
    expect(loaded()).toBeNull();
    const room = () => document.documentElement.style.getPropertyValue("--bottom-bar");
    expect(room()).toBe("0px");
    await userEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(room()).toBe("");
    expect(loaded()).toHaveAttribute("src", script.src);
    expect(loaded()).toHaveAttribute("data-domain", "devlogia.test");
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    unmount();
    render(<ConsentBanner script={script} />);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  test("a no is remembered and can be changed on the settings page", async () => {
    render(<ConsentBanner script={script} />);
    await userEvent.click(screen.getByRole("button", { name: "No, thanks" }));
    expect(loaded()).toBeNull();
    render(<StatisticsChoice service="Plausible" />);
    expect(screen.getByRole("status")).toHaveTextContent("You do not allow");
    await userEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(loaded()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Allow" })).toHaveFocus();
    expect(screen.getByRole("button", { name: "Allow" })).toHaveAttribute("aria-disabled", "true");
  });

  test("browsers that ask not to be tracked are not asked", () => {
    vi.stubGlobal("navigator", { ...navigator, doNotTrack: "1" });
    localStorage.setItem("devlogia-statistics", "granted");
    render(<ConsentBanner script={script} />);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    expect(loaded()).toBeNull();
  });
});

test("the script is configured by the environment, and an incomplete configuration is off", () => {
  expect(statisticsScript({})).toBeNull();
  expect(statisticsScript({ ANALYTICS_PROVIDER: "none" })).toBeNull();
  expect(statisticsScript({ ANALYTICS_PROVIDER: "umami", ANALYTICS_WEBSITE_ID: "1" })).toBeNull();
  expect(statisticsScript({ ANALYTICS_PROVIDER: "umami", ANALYTICS_WEBSITE_ID: "1", ANALYTICS_SCRIPT_URL: "https://u.example/s.js" })).toMatchObject({
    service: "Umami",
    attributes: { "data-website-id": "1" },
  });
  expect(statisticsScript({ ANALYTICS_PROVIDER: "Plausible", ANALYTICS_DOMAIN: "a.example" })?.attributes).toEqual({ "data-domain": "a.example" });
});
