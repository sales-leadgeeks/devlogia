type Schema = {
  readonly $ref?: string;
  readonly type?: string | readonly string[];
  readonly enum?: readonly unknown[];
  readonly const?: unknown;
  readonly default?: unknown;
  readonly description?: string;
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly required?: readonly string[];
  readonly items?: Schema;
  readonly anyOf?: readonly Schema[];
  readonly oneOf?: readonly Schema[];
  readonly additionalProperties?: boolean | Schema;
};

const isSimple = (text: string) => !/[ |]/.test(text) || text.startsWith("{");
const listOf = (item: string) => (isSimple(item) ? `${item}[]` : `(${item})[]`);

/** Writes a JSON schema the way TypeScript would, which is shorter than the schema and says more than an example. */
export function shapeOf(schema: unknown, indent = ""): string {
  const { $ref, type, enum: values, const: only, properties, required = [], items, anyOf, oneOf, additionalProperties } = (schema ?? {}) as Schema;
  if ($ref) {
    return $ref.split("/").at(-1)!;
  }
  if (only !== undefined) {
    return JSON.stringify(only);
  }
  if (values) {
    return values.map((value) => JSON.stringify(value)).join(" | ");
  }
  const options = anyOf ?? oneOf;
  if (options) {
    return [...new Set(options.map((option) => shapeOf(option, indent)))].join(" | ");
  }
  if (Array.isArray(type)) {
    return type.join(" | ");
  }
  if (type === "array") {
    return listOf(shapeOf(items, indent));
  }
  if (properties) {
    const inner = `${indent}  `;
    const lines = Object.entries(properties).map(([name, property]) => {
      // A field with a default can be left out.
      const mark = required.includes(name) && property.default === undefined ? "" : "?";
      const note = property.description ? `  // ${property.description}` : property.default !== undefined ? `  // ${JSON.stringify(property.default)} when it is missing` : "";
      return `${inner}${name}${mark}: ${shapeOf(property, inner)}${note}`;
    });
    return `{\n${lines.join("\n")}\n${indent}}`;
  }
  if (type === "object") {
    return typeof additionalProperties === "object" && Object.keys(additionalProperties).length > 0 ? `{ [name]: ${shapeOf(additionalProperties, indent)} }` : "object";
  }
  return type === "integer" ? "number" : ((type as string | undefined) ?? "any");
}
