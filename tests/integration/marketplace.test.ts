import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { POST as checkout } from "@/app/api/billing/checkout/route";
import { POST as onboard } from "@/app/api/billing/connect/onboard/route";
import { GET as revenue } from "@/app/api/billing/revenue/route";
import { DELETE as uninstall, POST as install } from "@/app/api/plugins/[id]/install/route";
import { PUT as setPrice } from "@/app/api/plugins/[id]/price/route";
import { DELETE as deletePlugin } from "@/app/api/plugins/[id]/route";
import { POST as webhook } from "@/app/api/webhooks/stripe/route";
import type { SessionUser } from "@/lib/api/handler";
import { transferWaitingPayouts } from "@/lib/billing/payouts";

import { auditActions, createUser, prisma, unique } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

const SECRET = "whsec_test";
type StripeRequest = { readonly path: string; readonly body: URLSearchParams; readonly idempotencyKey: string | null };
let requests: StripeRequest[];
let failTransfers: boolean;
let failCheckout: string | null;

let manager: SessionUser;
let buyer: { id: string };
let seller: { id: string };
let pluginId: string;

/** Answers for Stripe's API. The real library sends the requests, so their form is right. */
function answer({ path }: StripeRequest): Response {
  const id = unique("id").replace(/-/g, "");
  switch (path) {
    case "/v1/customers":
      return Response.json({ id: `cus_${id}`, object: "customer" });
    case "/v1/accounts":
      return Response.json({ id: `acct_${id}`, object: "account" });
    case "/v1/account_links":
      return Response.json({ object: "account_link", url: "https://connect.stripe.com/setup/x" });
    case "/v1/checkout/sessions":
      return failCheckout
        ? Response.json({ error: { type: failCheckout, message: "Amount must be at least $0.50 usd" } }, { status: 400 })
        : Response.json({ id: `cs_${id}`, object: "checkout.session", url: "https://checkout.stripe.com/pay/x" });
    case "/v1/transfers":
      return failTransfers
        ? Response.json({ error: { type: "invalid_request_error", code: "balance_insufficient", message: "Insufficient funds" } }, { status: 400 })
        : Response.json({ id: `tr_${id}`, object: "transfer" });
    default:
      throw new Error(`Unexpected request to Stripe: ${path}`);
  }
}

beforeEach(async () => {
  vi.stubEnv("BILLING_PROVIDER", "stripe");
  vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_123");
  vi.stubEnv("STRIPE_WEBHOOK_SECRET", `whsec_connect, ${SECRET}`);
  vi.stubEnv("PLATFORM_FEE_PCT", "0.2");
  vi.stubEnv("BETA_MODULES", "all");
  requests = [];
  failTransfers = false;
  failCheckout = null;
  vi.stubGlobal("fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const request = { path: new URL(String(url)).pathname, body: new URLSearchParams(String(init?.body ?? "")), idempotencyKey: new Headers(init?.headers).get("idempotency-key") };
    requests.push(request);
    return answer(request);
  });

  manager = await createUser("admin");
  signIn(manager);
  const organization = (name: string) => prisma.tenant.create({ data: { name, slug: unique(name) }, select: { id: true } });
  [buyer, seller] = [await organization("Buyer"), await organization("Seller")];
  pluginId = (await prisma.plugin.create({ data: { name: "Charts", slug: unique("charts"), visibility: "PUBLIC", publisherTenantId: seller.id } })).id;
  expect((await call(setPrice, { method: "PUT", params: { id: pluginId }, body: { price: { cents: 1_000, currency: "USD" } } })).status).toBe(200);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const buy = (tenantId = buyer.id) => call(checkout, { body: { pluginId, tenantId } });
const sent = (path: string) => requests.filter((request) => request.path === path);

/** Sends an event signed like Stripe signs it. */
async function deliver(type: string, object: object, { id = unique("evt"), secret = SECRET } = {}) {
  const body = JSON.stringify({ id, object: "event", type, created: Math.floor(Date.now() / 1_000), data: { object } });
  const signature = new Stripe("sk_test_123").webhooks.generateTestHeaderString({ payload: body, secret });
  return call(webhook, { body, headers: { "Stripe-Signature": signature } });
}

/** The session that Stripe reports after somebody paid on the page that the checkout opened. */
function paidSession(fields: object = {}) {
  const { body } = sent("/v1/checkout/sessions").at(-1)!;
  const metadata = Object.fromEntries(["tenantId", "productId", "sellerTenantId", "authorCents", "connectAccountId"].map((name) => [name, body.get(`metadata[${name}]`) ?? ""]));
  return {
    id: unique("cs"),
    object: "checkout.session",
    payment_status: "paid",
    payment_intent: unique("pi"),
    amount_subtotal: 1_000,
    amount_total: 1_110,
    total_details: { amount_tax: 110 },
    currency: "usd",
    invoice: unique("in"),
    metadata,
    ...fields,
  };
}

const orderOf = (paymentIntentId: string) =>
  prisma.order.findUnique({ where: { paymentIntentId }, include: { revenueSplit: { include: { payout: { include: { billingAccount: true } } } } } });
const isInstalled = async () => (await prisma.pluginInstall.count({ where: { pluginId, tenantId: buyer.id, status: "ACTIVE" } })) === 1;

async function connectSeller() {
  expect((await call(onboard, { body: { tenantId: seller.id } })).body).toEqual({ url: "https://connect.stripe.com/setup/x" });
  const { connectAccountId } = await prisma.billingAccount.findUniqueOrThrow({ where: { tenantId: seller.id } });
  return connectAccountId!;
}

describe("buying a plugin", () => {
  test("opens Stripe's page with the price of the catalogue, whatever the browser sends", async () => {
    const response = await call(checkout, { body: { pluginId, tenantId: buyer.id, priceCents: 1, successUrl: "https://evil.example" } });
    expect(response).toMatchObject({ status: 201, body: { url: "https://checkout.stripe.com/pay/x" } });
    const { body } = sent("/v1/checkout/sessions")[0];
    expect(body.get("line_items[0][price_data][unit_amount]")).toBe("1000");
    expect(body.get("line_items[0][price_data][currency]")).toBe("usd");
    expect(body.get("success_url")).toMatch(/\/admin\/plugins\?bought=/);
    expect(body.get("success_url")).not.toContain("evil");
    // Nothing is recorded before the money is there.
    expect(await prisma.order.count({ where: { tenantId: buyer.id } })).toBe(0);
    expect(await isInstalled()).toBe(false);
  });

  test("a refusal of Stripe is explained, and problems with the key are not", async () => {
    failCheckout = "invalid_request_error";
    expect(await buy()).toMatchObject({ status: 502, body: { error: "Stripe says: Amount must be at least $0.50 usd" } });
    failCheckout = "authentication_error";
    const { body } = await buy();
    expect(body.error).not.toContain("Amount");
  });

  test("uses one customer in Stripe per organization", async () => {
    await buy();
    await buy();
    expect(sent("/v1/customers")).toHaveLength(1);
    expect(sent("/v1/customers")[0].idempotencyKey).toMatch(/^customer-/);
  });

  test("a payment is recorded once, installs the plugin and notes the shares without taxes", async () => {
    await buy();
    const session = paidSession();
    const event = { id: unique("evt") };
    expect((await deliver("checkout.session.completed", session, event)).body).toEqual({ status: "done" });
    // Stripe repeats events, and may report the same payment with another one.
    expect((await deliver("checkout.session.completed", session, event)).body).toEqual({ status: "duplicate" });
    expect((await deliver("checkout.session.async_payment_succeeded", session)).body).toEqual({ status: "duplicate" });

    expect(await prisma.order.count({ where: { tenantId: buyer.id } })).toBe(1);
    expect(await orderOf(session.payment_intent)).toMatchObject({
      status: "PAID",
      totalCents: 1_110,
      taxCents: 110,
      revenueSplit: { platformAmountCents: 200, authorAmountCents: 800, settled: false, payout: { status: "PENDING", amountCents: 800, billingAccount: { tenantId: seller.id } } },
    });
    expect(await isInstalled()).toBe(true);
    expect((await buy()).status).toBe(409);
  });

  test("many deliveries at the same moment still count once", async () => {
    await buy();
    const session = paidSession();
    const event = { id: unique("evt") };
    const answers = await Promise.all(Array.from({ length: 5 }, () => deliver("checkout.session.completed", session, event)));
    expect(answers.filter(({ body }) => body.status === "done")).toHaveLength(1);
    expect(await prisma.order.count({ where: { paymentIntentId: session.payment_intent } })).toBe(1);
  });

  test("waits for money that takes days", async () => {
    await buy();
    const session = paidSession();
    expect((await deliver("checkout.session.completed", { ...session, payment_status: "unpaid" })).body.status).toBe("ignored");
    expect(await isInstalled()).toBe(false);
    expect((await deliver("checkout.session.async_payment_succeeded", session)).body.status).toBe("done");
    expect(await isInstalled()).toBe(true);
  });

  test("a failure leaves nothing behind, so that Stripe's next attempt works", async () => {
    await buy();
    const session = paidSession();
    const event = { id: unique("evt") };
    const broken = { ...session, metadata: { ...session.metadata, productId: "missing" } };
    expect((await deliver("checkout.session.completed", broken, event)).status).toBe(500);
    expect(await prisma.stripeEvent.count({ where: { id: event.id } })).toBe(0);
    expect((await deliver("checkout.session.completed", session, event)).body.status).toBe("done");
  });

  test("events without a right signature change nothing", async () => {
    await buy();
    const session = paidSession();
    expect((await deliver("checkout.session.completed", session, { secret: "whsec_other" })).status).toBe(400);
    expect((await call(webhook, { body: "{}" })).status).toBe(400);
    expect(await orderOf(session.payment_intent)).toBeNull();
    expect((await deliver("invoice.created", { id: "in_1" })).body.status).toBe("ignored");
  });

  test("is refused for free plugins, one's own plugins, and people who may not", async () => {
    expect((await buy(seller.id)).status).toBe(409);
    await call(setPrice, { method: "PUT", params: { id: pluginId }, body: { price: null } });
    expect((await buy()).status).toBe(404);
    signIn(await createUser("editor"));
    expect((await buy()).status).toBe(403);
    vi.stubEnv("BILLING_PROVIDER", "none");
    signIn(manager);
    expect((await buy()).status).toBe(503);
    expect((await call(webhook, { body: "{}" })).status).toBe(503);
  });
});

describe("refunds", () => {
  test("a full refund ends the use and the waiting share", async () => {
    await buy();
    const session = paidSession();
    await deliver("checkout.session.completed", session);
    const charge = { id: unique("ch"), object: "charge", payment_intent: session.payment_intent, amount_refunded: 1_110, refunded: true };
    expect((await deliver("charge.refunded", { ...charge, amount_refunded: 100, refunded: false })).body.status).toBe("done");
    expect(await isInstalled()).toBe(true);
    expect((await deliver("charge.refunded", charge)).body.status).toBe("done");
    expect(await isInstalled()).toBe(false);
    const order = await orderOf(session.payment_intent);
    expect(order).toMatchObject({ status: "REFUNDED", revenueSplit: { payout: { status: "FAILED" } } });
    expect(await auditActions(order!.id)).toEqual(expect.arrayContaining(["billing:paid", "billing:partly_refunded", "billing:refunded"]));
    // It can be bought again.
    expect((await buy()).status).toBe(201);
  });

  test("a refund that arrives before its payment is repeated, one of another shop is not", async () => {
    await buy();
    const session = paidSession();
    const charge = { id: unique("ch"), object: "charge", payment_intent: session.payment_intent, amount_refunded: 1_110, refunded: true, metadata: session.metadata };
    expect((await deliver("charge.refunded", charge)).status).toBe(500);
    await deliver("checkout.session.completed", session);
    expect((await deliver("charge.refunded", charge)).body.status).toBe("done");
    expect((await deliver("charge.refunded", { ...charge, payment_intent: unique("pi"), metadata: {} })).body.status).toBe("ignored");
  });
});

describe("paying authors", () => {
  test("a connected author gets the share with the payment, without the taxes", async () => {
    const account = await connectSeller();
    await buy();
    // Stripe has not checked the account yet.
    expect(sent("/v1/checkout/sessions")[0].body.get("payment_intent_data[transfer_data][destination]")).toBeNull();
    await deliver("account.updated", { id: account, object: "account", charges_enabled: true, payouts_enabled: true }, { secret: "whsec_connect" });
    await buy();
    const { body } = sent("/v1/checkout/sessions")[1];
    expect(body.get("payment_intent_data[transfer_data][destination]")).toBe(account);
    expect(body.get("payment_intent_data[transfer_data][amount]")).toBe("800");

    const session = paidSession();
    await deliver("checkout.session.completed", session);
    expect((await orderOf(session.payment_intent))?.revenueSplit).toMatchObject({ settled: true, payout: { status: "PAID", connectAccountId: account } });
  });

  test("the shares are those of the moment of the checkout", async () => {
    await buy();
    const session = paidSession();
    vi.stubEnv("PLATFORM_FEE_PCT", "0.9");
    await prisma.plugin.update({ where: { id: pluginId }, data: { publisherTenantId: buyer.id } });
    await deliver("checkout.session.completed", session);
    expect((await orderOf(session.payment_intent))?.revenueSplit).toMatchObject({ authorAmountCents: 800, payout: { billingAccount: { tenantId: seller.id } } });
  });

  test("a waiting share is transferred once the account is ready, and only once", async () => {
    await buy();
    const session = paidSession();
    await deliver("checkout.session.completed", session);
    const payout = async () => (await orderOf(session.payment_intent))!.revenueSplit!.payout!;
    await transferWaitingPayouts();
    expect(sent("/v1/transfers")).toHaveLength(0);

    const account = await connectSeller();
    await deliver("account.updated", { id: account, object: "account", charges_enabled: true, payouts_enabled: true });
    failTransfers = true;
    await transferWaitingPayouts();
    expect((await payout()).status).toBe("PENDING");

    failTransfers = false;
    await transferWaitingPayouts();
    const { body, idempotencyKey } = sent("/v1/transfers").at(-1)!;
    expect([body.get("amount"), body.get("currency"), body.get("destination")]).toEqual(["800", "usd", account]);
    expect(idempotencyKey).toBe(`payout-${(await payout()).id}`);
    expect(await payout()).toMatchObject({ status: "PAID", stripeTransferId: expect.stringMatching(/^tr_/) });

    const count = sent("/v1/transfers").length;
    await transferWaitingPayouts();
    expect(sent("/v1/transfers")).toHaveLength(count);
  });

  test("onboarding goes on with the same account", async () => {
    const first = await connectSeller();
    expect(await connectSeller()).toBe(first);
    expect(sent("/v1/accounts")).toHaveLength(1);
    await deliver("account.updated", { id: first, object: "account", charges_enabled: false, payouts_enabled: false, details_submitted: true });
    expect((await prisma.billingAccount.findUniqueOrThrow({ where: { tenantId: seller.id } })).status).toBe("RESTRICTED");
  });
});

describe("the catalogue", () => {
  const change = (handler: typeof install, method: string, tenantId = buyer.id) => call(handler, { method, params: { id: pluginId }, body: { tenantId } });

  test("free plugins are used at once, others after the payment", async () => {
    expect((await change(install, "POST")).status).toBe(402);
    expect((await change(install, "POST", seller.id)).status).toBe(200);
    await call(setPrice, { method: "PUT", params: { id: pluginId }, body: { price: null } });
    expect((await change(install, "POST")).status).toBe(200);
    expect(await isInstalled()).toBe(true);
    expect((await change(uninstall, "DELETE")).status).toBe(200);
    expect((await change(uninstall, "DELETE")).status).toBe(404);
  });

  test("somebody who paid can remove the plugin and use it again, also after the price changed", async () => {
    await buy();
    await deliver("checkout.session.completed", paidSession());
    await change(uninstall, "DELETE");
    await call(setPrice, { method: "PUT", params: { id: pluginId }, body: { price: { cents: 9_900, currency: "usd" } } });
    expect((await change(install, "POST")).status).toBe(200);
  });

  test("a plugin that was sold cannot be deleted, another one can", async () => {
    await buy();
    await deliver("checkout.session.completed", paidSession());
    expect((await call(deletePlugin, { method: "DELETE", params: { id: pluginId } })).status).toBe(409);
    const other = await prisma.plugin.create({ data: { name: "Free", slug: unique("free"), visibility: "PUBLIC", extensions: { create: { key: "a", name: "A", entrypoint: "x" } }, installs: { create: { tenantId: buyer.id } } } });
    expect((await call(deletePlugin, { method: "DELETE", params: { id: other.id } })).status).toBe(200);
  });

  test("prices are checked", async () => {
    for (const price of [{ cents: 49, currency: "usd" }, { cents: 100, currency: "dollar" }, { cents: 1.5, currency: "usd" }]) {
      expect((await call(setPrice, { method: "PUT", params: { id: pluginId }, body: { price } })).status).toBe(400);
    }
    signIn(await createUser("editor"));
    expect((await call(setPrice, { method: "PUT", params: { id: pluginId }, body: { price: null } })).status).toBe(403);
  });
});

test("sales are added up per currency, without refunds, and exported completely", async () => {
  await buy();
  await deliver("checkout.session.completed", paidSession());
  const refunded = await prisma.order.create({
    data: { tenantId: buyer.id, productId: (await prisma.product.findFirstOrThrow({ where: { pluginId } })).id, unitPriceCents: 1_000, totalCents: 1_000, status: "REFUNDED", paymentIntentId: unique("pi") },
  });
  const report = (await call(revenue, { path: `/api/billing/revenue?tenantId=${buyer.id}` })).body;
  expect(report.totals).toEqual([
    { currency: "usd", orders: 1, totalCents: 1_110, taxCents: 110, platformCents: 200, authorCents: 800, refundedOrders: 1, refundedCents: 1_000 },
  ]);
  expect(report.orders).toHaveLength(2);
  const csv = (await call(revenue, { path: `/api/billing/revenue?tenantId=${buyer.id}&format=csv` })).body as string;
  expect(csv.trim().split(/\r?\n/)).toHaveLength(3);
  expect(csv).toContain(refunded.id);
  signIn(await createUser("editor"));
  expect((await call(revenue)).status).toBe(403);
});
