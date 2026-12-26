"use client";

import { signOut } from "next-auth/react";

import { Button } from "@/components/ui/button";

export function SignOutButton() {
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="shrink-0 whitespace-nowrap text-inherit hover:bg-background/10 hover:text-inherit"
      onClick={() => signOut({ callbackUrl: "/admin/login" })}
    >
      Sign out
    </Button>
  );
}
