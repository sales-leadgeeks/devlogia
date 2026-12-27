import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/account/LoginForm";
import { oauthProviders } from "@/lib/account/oauth";
import { auth } from "@/lib/auth";
import { safeCallbackPath } from "@/lib/auth/public-pages";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = {
  ...buildMetadata({ title: "Sign in", description: "Sign in to the Devlogia console." }),
  robots: { index: false },
};

const NOTICES: Record<string, string> = {
  password: "Your password was changed. Sign in with the new one.",
  welcome: "Your account is ready. Sign in to start.",
};

type LoginPageProps = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const read = (name: string) => (typeof params[name] === "string" ? params[name] : undefined);
  const callbackPath = safeCallbackPath(read("callbackUrl"));
  // The proxy only sees that there is a cookie. Whether its session still exists is checked here.
  if (await auth().catch(() => null)) {
    redirect(callbackPath);
  }

  return (
    <LoginForm
      callbackPath={callbackPath}
      providers={oauthProviders()}
      errorCode={read("error")}
      notice={NOTICES[read("notice") ?? ""]}
    />
  );
}
