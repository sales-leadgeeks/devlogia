import { exportAccount } from "@/lib/account/personal-data";
import { route } from "@/lib/api/handler";

export const maxDuration = 300;

/** Everything the site knows about the account that asks, as a JSON file. */
export const GET = route(
  { access: "session", rateLimit: { name: "account-export", limit: 5, windowMs: 60 * 60_000, by: "user" } },
  async ({ user }) =>
    new Response(await exportAccount(user.id), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="my-data-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    }),
);
