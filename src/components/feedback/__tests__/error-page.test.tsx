import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import ConsoleError from "@/app/admin/(console)/error";
import AccountError from "@/app/admin/(auth)/error";
import GlobalError from "@/app/global-error";
import PublicError from "@/app/[lang]/error";
import DevelopersError from "@/app/[lang]/developers/error";

const error = Object.assign(new Error("SELECT * FROM secrets failed"), { digest: "4711" });

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => vi.restoreAllMocks());

describe("error pages", () => {
  test.each([
    ["account", AccountError, "/admin/login"],
    ["public", PublicError, "/blog"],
    ["developers", DevelopersError, "/developers"],
    ["console", ConsoleError, "/admin/dashboard"],
  ])("%s: offers to try again and a way out, and shows the code but not the cause", async (_name, Page, home) => {
    const retry = vi.fn();
    render(<Page error={error} retry={retry} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
    expect(screen.getByRole("link")).toHaveAttribute("href", home);
    expect(screen.getByRole("alert")).toHaveTextContent("4711");
    expect(document.body).not.toHaveTextContent("secrets");
  });

  test("the last resort is a whole document of its own and can try again", async () => {
    const retry = vi.fn();
    const markup = renderToStaticMarkup(<GlobalError error={error} retry={retry} />);
    expect(markup).toMatch(/^<html lang="en".*<body/);
    expect(markup).toContain("4711");
    expect(markup).not.toContain("secrets");
    expect(markup).not.toContain("class=");

    render(<GlobalError error={error} retry={retry} />);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});
