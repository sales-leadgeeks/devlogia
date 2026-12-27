import { writeFileSync } from "node:fs";
import path from "node:path";

import { stringify } from "yaml";

import { buildOpenApiDocument } from "@/lib/openapi/document";

const root = path.resolve(__dirname, "../..");

/** Two files with the same content: one for people and tools, one that the site serves and shows. */
async function main() {
  const document = await buildOpenApiDocument();
  writeFileSync(path.join(root, "openapi.yaml"), stringify(document, { lineWidth: 120, aliasDuplicateObjects: false }));
  writeFileSync(path.join(root, "src/lib/openapi/openapi.json"), `${JSON.stringify(document, null, 2)}\n`);
  console.log(`Described ${Object.values(document.paths).flatMap((methods) => Object.keys(methods)).length} operations.`);
  // Some routes keep connections open.
  process.exit(0);
}

void main();
