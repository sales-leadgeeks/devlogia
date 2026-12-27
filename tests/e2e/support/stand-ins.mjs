/**
 * Stands in for other companies' servers in the browser tests: an AI provider, Stripe, a federation
 * index and Sentry. The answers are made from the requests, so the tests see that they arrived.
 */
import { createHmac, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { gunzipSync } from "node:zlib";

const PORT = 3002;
const PIECE_DELAY_MS = 40;

const materials = (input) =>
  Object.fromEntries([...input.matchAll(/<(material-[0-9a-f]+) name="([^"]+)">\n([\s\S]*?)\n<\/\1>/g)].map(([, , name, text]) => [name, text]));

const JSON_ANSWERS = {
  suggestions: ({ article }) => {
    const [first] = article.split(/(?<=\.)\s/);
    return { suggestions: [{ before: first, after: `${first.slice(0, -1)}, said better.`, reason: "Shows how a suggestion looks." }] };
  },
  metadata: () => ({ titles: ["A title from the AI", "Another title"], summary: "A summary from the AI.", slug: "a-title-from-the-ai", tags: ["ai-tag"] }),
  outline: ({ title }) => ({ sections: [{ heading: `Why ${title}`, points: ["First point", "Second point"] }] }),
  translation: (texts) => Object.fromEntries(Object.entries(texts).map(([name, text]) => [name, `[ID] ${text}`])),
};

function writeText(texts, system) {
  if (texts.selection) {
    return `${texts.selection} It is clearer now. See https://not-in-the-text.example/page.`;
  }
  if (system.includes("translator")) {
    return `[ID] ${texts.article}`;
  }
  return "The next paragraph, written word by word by the AI.";
}

async function complete(text, response) {
  const body = JSON.parse(text);
  const [{ content: system }, { content: input }] = body.messages;
  const texts = materials(input);
  const format = body.response_format?.json_schema?.name;
  const answer = format ? JSON.stringify(JSON_ANSWERS[format](texts)) : writeText(texts, system);
  const usage = { prompt_tokens: Math.ceil(input.length / 4), completion_tokens: Math.ceil(answer.length / 4) };

  if (!body.stream) {
    response.setHeader("Content-Type", "application/json");
    response.end(JSON.stringify({ choices: [{ message: { content: answer }, finish_reason: "stop" }], usage }));
    return;
  }
  response.setHeader("Content-Type", "text/event-stream");
  const send = (data) => response.write(`data: ${JSON.stringify(data)}\n\n`);
  for (const content of answer.match(/\S+\s*/g) ?? []) {
    send({ choices: [{ delta: { content }, finish_reason: null }] });
    await new Promise((resolve) => setTimeout(resolve, PIECE_DELAY_MS));
  }
  send({ choices: [{ delta: {}, finish_reason: "stop" }] });
  send({ choices: [], usage });
  response.end("data: [DONE]\n\n");
}

const json = (response, body, status = 200) => response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(body));

/** Checkout pages that were opened, by the ID of their session. */
const sessions = new Map();

function openCheckout(form, response) {
  const id = `cs_test_${randomUUID()}`;
  const metadata = Object.fromEntries([...form].flatMap(([name, value]) => (/^metadata\[(\w+)\]$/.exec(name)?.[1] ? [[/^metadata\[(\w+)\]$/.exec(name)[1], value]] : [])));
  const amount = Number(form.get("line_items[0][price_data][unit_amount]"));
  sessions.set(id, { name: form.get("line_items[0][price_data][product_data][name]"), currency: form.get("line_items[0][price_data][currency]"), amount, metadata, back: form.get("success_url") });
  json(response, { id, object: "checkout.session", url: `http://127.0.0.1:${PORT}/pay/${id}` });
}

/** What Stripe does after somebody paid: it tells the site, and sends the person back. */
async function pay(id, response) {
  const { currency, amount, metadata, back } = sessions.get(id);
  const session = {
    id,
    object: "checkout.session",
    payment_status: "paid",
    payment_intent: `pi_${id}`,
    amount_subtotal: amount,
    amount_total: amount,
    total_details: { amount_tax: 0 },
    currency,
    metadata,
  };
  const body = JSON.stringify({ id: `evt_${id}`, object: "event", type: "checkout.session.completed", created: Math.floor(Date.now() / 1000), data: { object: session } });
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", process.env.STRIPE_WEBHOOK_SECRET ?? "").update(`${timestamp}.${body}`).digest("hex");
  const answer = await fetch(`${new URL(back).origin}/api/webhooks/stripe`, { method: "POST", headers: { "Stripe-Signature": `t=${timestamp},v1=${signature}` }, body });
  if (!answer.ok) {
    response.writeHead(500).end(`The site answered ${answer.status}`);
    return;
  }
  response.writeHead(303, { Location: back }).end();
}

/** What the site sent to Sentry. */
const reports = [];

const INDEX = {
  items: [
    { postId: "1", slug: "hello", tenantSlug: "neighbour", title: "An article of the neighbour", url: "https://neighbour.example/hello", summary: "From another site.", tags: ["news"], score: 1 },
    { postId: "2", slug: "bad", tenantSlug: "neighbour", title: "A dangerous link", url: "javascript:alert(1)", score: 0.5 },
  ],
};

const server = createServer(async (request, response) => {
  const { method, url } = request;
  if (url === "/health") {
    response.end("ok");
    return;
  }
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  const text = (request.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString("utf8");
  if (url.startsWith("/api/1/envelope/")) {
    reports.push(...text.split("\n").filter((line) => line.includes('"exception"')));
    return json(response, {});
  }
  if (url === "/sentry-reports") {
    return json(response, reports.map((line) => JSON.parse(line)));
  }
  const page = /^\/pay\/(\w[\w-]*)$/.exec(url)?.[1];
  if (page && sessions.has(page)) {
    if (method === "POST") {
      await pay(page, response);
      return;
    }
    const { name, amount, currency } = sessions.get(page);
    response.setHeader("Content-Type", "text/html");
    response.end(`<h1>${name}</h1><p>${amount} ${currency}</p><form method="post"><button>Pay</button></form>`);
    return;
  }
  switch (method === "POST" ? url : null) {
    case "/v1/chat/completions":
      return complete(text, response);
    case "/v1/customers":
      return json(response, { id: `cus_${randomUUID()}`, object: "customer" });
    case "/v1/checkout/sessions":
      return openCheckout(new URLSearchParams(text), response);
    case "/federation/query":
      return json(response, INDEX);
    case "/federation/ingest":
      return json(response, {});
    default:
      return json(response, { error: { type: "invalid_request_error", message: `The stand-in does not know ${method} ${url}` } }, 404);
  }
});

server.listen(PORT, "127.0.0.1", () => console.log(`Stand-ins on ${PORT}`));
