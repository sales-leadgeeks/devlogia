/**
 * Stands in for an AI provider in the browser tests, with OpenAI's "chat completions" protocol. The
 * answers are made from the request, so the tests see that the right text arrived.
 */
import { createServer } from "node:http";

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

const server = createServer(async (request, response) => {
  if (request.url === "/health") {
    response.end("ok");
    return;
  }
  if (request.method !== "POST" || !request.url?.endsWith("/chat/completions")) {
    response.writeHead(404).end();
    return;
  }
  let text = "";
  for await (const chunk of request) {
    text += chunk;
  }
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
});

server.listen(PORT, "127.0.0.1", () => console.log(`AI test server on ${PORT}`));
