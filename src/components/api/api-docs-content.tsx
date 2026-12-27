import { Badge } from "@/components/ui/badge";
import type { OpenApiDocument, OpenApiOperation } from "@/lib/openapi/document";
import json from "@/lib/openapi/openapi.json";
import { shapeOf } from "@/lib/openapi/shape";

const { info, tags, paths, components } = json as unknown as OpenApiDocument;

const METHODS = { get: "success", post: "info", patch: "warning", put: "warning", delete: "danger" } as const;

const operationsOf = (tag: string) =>
  Object.entries(paths).flatMap(([path, methods]) =>
    Object.entries(methods).flatMap(([method, operation]) => (operation.tags.includes(tag) ? [{ path, method: method as keyof typeof METHODS, operation }] : [])),
  );

/** Every error the operations mention, once. */
const ERRORS = Object.entries(
  Object.assign({}, ...Object.values(paths).flatMap((methods) => Object.values(methods).map(({ responses }) => responses))) as Record<string, { description: string }>,
)
  .filter(([status]) => Number(status) >= 400)
  .map(([status, { description }]) => [status, description] as const);

/** "`posts:read`" as code. */
function Text({ children }: { readonly children: string }) {
  return children.split(/(`[^`]+`)/).map((part, index) =>
    part.startsWith("`") ? (
      <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">
        {part.slice(1, -1)}
      </code>
    ) : (
      part
    ),
  );
}

function Shape({ title, schema }: { readonly title: string; readonly schema: unknown }) {
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-medium">{title}</figcaption>
      <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-border bg-muted/40 p-4 font-mono text-xs leading-relaxed">
        {shapeOf(schema)}
      </pre>
    </figure>
  );
}

type Content = Readonly<Record<string, { readonly schema: unknown }>>;
const contentOf = (part: unknown) => Object.entries((part as { content?: Content } | undefined)?.content ?? {})[0];

const access = ({ security }: OpenApiOperation) => {
  const names = new Set(security.flatMap((entry) => Object.keys(entry)));
  if (security.length === 0) return null;
  if (security.some((entry) => Object.keys(entry).length === 0)) return "Key optional";
  return names.has("cron") ? "Needs CRON_SECRET" : names.has("metrics") ? "Needs METRICS_API_KEY" : "Needs a key";
};

function Operation({ path, method, operation }: ReturnType<typeof operationsOf>[number]) {
  const { operationId, summary, description, parameters = [], requestBody, responses } = operation;
  const [success, ...others] = Object.entries(responses);
  const [type, answer] = contentOf(success[1]) ?? [];
  const body = contentOf(requestBody)?.[1];
  const label = access(operation);
  return (
    <article id={operationId} className="scroll-mt-28 space-y-4 border-t border-border pt-8">
      <header className="space-y-2">
        <p className="flex flex-wrap items-center gap-3">
          <Badge variant={METHODS[method]}>{method.toUpperCase()}</Badge>
          <code className="break-all font-mono text-sm">{path}</code>
          {label ? <Badge>{label}</Badge> : null}
        </p>
        <h3 className="text-lg font-semibold">{summary}</h3>
        {description ? (
          <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
            <Text>{description}</Text>
          </p>
        ) : null}
      </header>
      {parameters.length > 0 ? (
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
          {(parameters as ReadonlyArray<{ name: string; in: string; required: boolean; description?: string; schema: { default?: unknown } }>).map((parameter) => (
            <div key={`${parameter.in}-${parameter.name}`} className="contents">
              <dt>
                <code className="font-mono">{parameter.name}</code> <span className="text-xs text-muted-foreground">{parameter.in}</span>
              </dt>
              <dd className="text-muted-foreground">
                <code className="font-mono text-xs">{shapeOf(parameter.schema)}</code>
                {parameter.required ? ", required" : parameter.schema.default ? `, ${JSON.stringify(parameter.schema.default)} when it is missing` : ""}
                {parameter.description ? `. ${parameter.description}` : ""}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
      {body ? <Shape title="Send" schema={body.schema} /> : null}
      {answer ? <Shape title={`Answer ${success[0]}, ${type}`} schema={answer.schema} /> : null}
      {others.length > 0 ? <p className="text-sm text-muted-foreground">Other answers: {others.map(([status]) => status).join(", ")}</p> : null}
    </article>
  );
}

export function ApiDocsContent() {
  return (
    <div className="min-w-0 space-y-20">
      {tags.map(({ name, description }) => (
        <section key={name} id={name.toLowerCase()} className="scroll-mt-28 space-y-8">
          <header className="space-y-2">
            <h2 className="text-2xl font-semibold tracking-tight">{name}</h2>
            <p className="max-w-2xl text-muted-foreground">{description}</p>
          </header>
          {operationsOf(name).map((entry) => (
            <Operation key={entry.operation.operationId} {...entry} />
          ))}
        </section>
      ))}
      <section id="shapes" className="scroll-mt-28 space-y-8">
        <h2 className="text-2xl font-semibold tracking-tight">Shapes</h2>
        {Object.entries(components.schemas).map(([name, schema]) => (
          <Shape key={name} title={name} schema={schema} />
        ))}
      </section>
      <section id="errors" className="scroll-mt-28 space-y-6">
        <h2 className="text-2xl font-semibold tracking-tight">Errors</h2>
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[max-content_1fr]">
          {ERRORS.map(([status, text]) => (
            <div key={status} className="contents">
              <dt className="font-mono">{status}</dt>
              <dd className="text-muted-foreground">
                <Text>{text}</Text>
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export function ApiDocsNavigation() {
  const links = [...tags.map(({ name }) => name), "Shapes", "Errors"];
  return (
    <nav aria-label="API sections" className="lg:sticky lg:top-28 lg:self-start">
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm lg:flex-col">
        {links.map((name) => (
          <li key={name}>
            <a href={`#${name.toLowerCase()}`} className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              {name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function ApiHero() {
  return (
    <header className="max-w-2xl space-y-4">
      <h1 className="text-4xl font-semibold tracking-tight">API</h1>
      <p className="text-lg leading-8 text-muted-foreground">
        <Text>{info.description}</Text>
      </p>
      <p className="text-sm">
        Send a key as <code className="font-mono">Authorization: Bearer devlogia_sk_…</code>. Administrators create keys in the console. For tools there is an{" "}
        <a href="/api/openapi.json" className="underline underline-offset-4">
          OpenAPI file
        </a>
        .
      </p>
    </header>
  );
}
