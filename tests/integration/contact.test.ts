import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { PUT as saveSettings } from "@/app/api/admin/settings/[group]/route";
import { POST as contact } from "@/app/api/contact/route";
import { writeSettings } from "@/lib/settings";

import { emailsTo } from "./helpers/email";
import { createUser, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const message = { name: "Rina", email: "rina@example.com", message: "Hello, I found a mistake.\nIn the second part." };

beforeEach(() => vi.stubEnv("EMAIL_PROVIDER", "log"));
afterEach(() => vi.unstubAllEnvs());

describe("the contact form", () => {
  test("sends the message to the address in the settings, and answers go to the sender", async () => {
    const owner = await createUser("superadmin");
    await writeSettings("contact", { email: "" }, owner.id);
    expect((await call(contact, { body: message })).status).toBe(503);

    const to = `${unique("inbox")}@devlogia.test`;
    signIn(owner);
    expect((await call(saveSettings, { method: "PUT", params: { group: "contact" }, body: { email: "not an address" } })).status).toBe(400);
    expect((await call(saveSettings, { method: "PUT", params: { group: "contact" }, body: { email: to } })).status).toBe(200);

    expect((await call(contact, { body: message })).body).toEqual({ ok: true });
    expect((await call(contact, { body: { ...message, website: "https://spam.example" } })).body).toEqual({ ok: true });
    const sent = await emailsTo(to);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ subject: "Message from Rina", headers: { "Reply-To": "rina@example.com" } });
    expect(sent[0].text).toContain("In the second part.");

    expect((await call(contact, { body: { ...message, email: "x" } })).status).toBe(400);
    await writeSettings("contact", { email: "" }, owner.id);
  });

  test("a line break in the name cannot add headers", async () => {
    const owner = await createUser("superadmin");
    const to = `${unique("inbox")}@devlogia.test`;
    await writeSettings("contact", { email: to }, owner.id);
    await call(contact, { body: { ...message, name: "Rina\r\nBcc: all@example.com" } });
    expect((await emailsTo(to))[0].subject).toBe("Message from Rina Bcc: all@example.com");
    await writeSettings("contact", { email: "" }, owner.id);
  });
});
