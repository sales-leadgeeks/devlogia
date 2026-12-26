import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { signIn, push } = vi.hoisted(() => ({ signIn: vi.fn(), push: vi.fn() }));
vi.mock("next-auth/react", () => ({ signIn }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));

import { LoginForm } from "@/components/account/LoginForm";

const show = (props: Partial<Parameters<typeof LoginForm>[0]> = {}) =>
  render(<LoginForm callbackPath="/admin/posts" providers={[]} {...props} />);

async function submit(email = "ada@example.com", password = "password123") {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Email"), email);
  await user.type(screen.getByLabelText("Password"), password);
  fireEvent.submit(screen.getByRole("button", { name: "Sign in" }).closest("form")!);
}

describe("LoginForm", () => {
  beforeEach(() => {
    signIn.mockReset().mockResolvedValue({ ok: true });
    push.mockReset();
  });

  it("renders email and password fields", () => {
    show();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByText(/Continue with/)).toBeNull();
  });

  it("shows validation error when email is invalid", async () => {
    show();
    await submit("invalid-email");
    expect(await screen.findByRole("alert")).toHaveTextContent(/valid email/i);
    expect(signIn).not.toHaveBeenCalled();
  });

  it("goes on to the page that was asked for", async () => {
    show();
    await submit();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/admin/posts"));
  });

  it("asks for a code only when the account needs one", async () => {
    signIn.mockResolvedValueOnce({ error: "CODE_REQUIRED" }).mockResolvedValueOnce({ error: "CODE_INVALID" });
    show();
    await submit();
    const code = await screen.findByLabelText("Code");
    fireEvent.change(code, { target: { value: "123456" } });
    fireEvent.submit(code.closest("form")!);
    expect(await screen.findByRole("alert")).toHaveTextContent(/not right or was used/);
    expect(signIn).toHaveBeenLastCalledWith("credentials", expect.objectContaining({ email: "ada@example.com", password: "password123", code: "123456" }));
    expect(code).toHaveValue("");
  });

  it("explains errors from redirects and never shows unknown text from the address", () => {
    show({ errorCode: "OAuthNoAccount", providers: [{ id: "github", name: "GitHub" }] });
    expect(screen.getByRole("alert")).toHaveTextContent(/Ask an administrator for an invite/);
    fireEvent.click(screen.getByRole("button", { name: "Continue with GitHub" }));
    expect(signIn).toHaveBeenCalledWith("github", { callbackUrl: "/admin/posts" });
  });

  it("uses a neutral text for unknown codes", () => {
    show({ errorCode: "Your account was hacked, call 555-1234" });
    expect(screen.getByRole("alert")).toHaveTextContent("Signing in did not work");
  });
});
