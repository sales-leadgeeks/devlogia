#!/usr/bin/env node
/**
 * Goes through a whole disaster with two databases of its own: fill one, back it up, restore the
 * backup into the other, and compare every table.
 *
 *   node scripts/database/test-backup.mjs [--container <name>]
 *
 * Only works on a local server, and removes the two databases it created.
 */
import { createWriteStream } from "node:fs";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { parseArgs } from "node:util";
import { createGunzip, createGzip } from "node:zlib";

import { PrismaClient } from "@prisma/client";

import { backup, restore } from "./backup.mjs";
import { createFreshDatabase } from "./db-fresh.mjs";
import { loadEnvFileInto } from "./local-db.mjs";

const { values: options } = parseArgs({ options: { container: { type: "string" } } });
loadEnvFileInto(".env", process.env);
const folder = await mkdtemp(path.join(tmpdir(), "devlogia-backup-"));
const databases = [];
let failures = 0;

function check(what, isTrue, details = "") {
  failures += isTrue ? 0 : 1;
  console.log(`${isTrue ? "ok    " : "FAILED"}  ${what}${isTrue ? "" : `  ${details}`}`);
}

const refuses = async (work, reason) => {
  try {
    await work();
    return "it was accepted";
  } catch (error) {
    return reason.test(error.message) ? null : error.message;
  }
};

/** Name, columns, number of rows and checksum of every table. */
async function describe(client) {
  const tables = await client.$queryRawUnsafe("SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() ORDER BY table_name");
  const result = {};
  // After a restore MySQL writes out the character set of each column, although it is that of the table.
  for (const { name } of tables) {
    const [[{ rows }], [checksum], [create]] = await Promise.all([
      client.$queryRawUnsafe(`SELECT COUNT(*) AS \`rows\` FROM \`${name}\``),
      client.$queryRawUnsafe(`CHECKSUM TABLE \`${name}\``),
      client.$queryRawUnsafe(`SHOW CREATE TABLE \`${name}\``),
    ]);
    result[name] = `${rows} rows, ${checksum.Checksum ?? checksum.f1}, ${(create["Create Table"] ?? create.f1).replace(/ AUTO_INCREMENT=\d+| CHARACTER SET utf8mb4/g, "")}`;
  }
  return result;
}

const connect = (url) => new PrismaClient({ datasources: { db: { url } } });

try {
  const source = await createFreshDatabase({ quiet: true });
  databases.push(source);
  const before = connect(source.url);
  const author = await before.user.findFirstOrThrow({ select: { id: true } });
  await before.post.create({
    data: { title: "Quotes ' \" \\ and 👩‍🚀 日本語", slug: "backup", contentMdx: `${"long ünicode text ".repeat(120_000)}\n\0;\n-- not a comment`, publishedAt: new Date("2026-03-29T01:59:59.999Z"), authorId: author.id },
  });
  await before.auditLog.create({ data: { action: "test:backup", meta: { nested: [1, null, "x'y"], emoji: "🎉" } } });

  const { file } = await backup(source.url, folder, options);
  check("a backup of the whole database", (await readdir(folder)).length === 1, String(await readdir(folder)));

  // Another empty database on the same server.
  const target = { ...source, database: `${source.database.slice(0, 55)}_restored`, url: null };
  const url = new URL(source.url);
  url.pathname = `/${target.database}`;
  target.url = url.href;
  const admin = connect(source.adminUrl);
  await admin.$executeRawUnsafe(`CREATE DATABASE \`${target.database}\``);
  await admin.$disconnect();
  databases.push(target);

  await restore(target.url, file, options);
  const after = connect(target.url);
  const [expected, actual] = [await describe(before), await describe(after)];
  const different = Object.keys({ ...expected, ...actual }).filter((name) => expected[name] !== actual[name]);
  check(`${Object.keys(expected).length} tables have the same columns and content`, different.length === 0 && Object.keys(expected).length > 50, different.slice(0, 3).map((name) => `\n${name}\n${expected[name]}\n${actual[name]}`).join(""));
  const [post, original] = await Promise.all([after, before].map((client) => client.post.findUniqueOrThrow({ where: { slug: "backup" } })));
  check("difficult text and times survive", JSON.stringify(post) === JSON.stringify(original));
  await Promise.all([before.$disconnect(), after.$disconnect()]);

  const notEmpty = await refuses(() => restore(target.url, file, options), /is not empty/);
  check("a database with tables is left alone", notEmpty === null, notEmpty);

  const cut = path.join(folder, "cut.sql.gz");
  const sql = await new Promise((resolve, reject) => {
    const chunks = [];
    readFile(file).then((bytes) => createGunzip().on("data", (chunk) => chunks.push(chunk)).on("end", () => resolve(Buffer.concat(chunks))).on("error", reject).end(bytes), reject);
  });
  await pipeline([sql.subarray(0, sql.length / 2)], createGzip(), createWriteStream(cut));
  const incomplete = await refuses(() => restore(target.url, cut, options), /is not a complete backup/);
  check("half a backup is refused before anything changes", incomplete === null, incomplete);

  const wrong = new URL(source.url);
  wrong.password = "wrong";
  const files = (await readdir(folder)).length;
  const denied = await refuses(() => backup(wrong.href, folder, options), /mysqldump ended with code/);
  check("a failed backup says so and leaves no file", denied === null && (await readdir(folder)).length === files, denied);
} catch (error) {
  check("the test could run", false, error.stack);
} finally {
  if (databases.length > 0) {
    const admin = connect(databases[0].adminUrl);
    for (const { database } of databases) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS \`${database}\``);
    }
    await admin.$disconnect();
  }
  await rm(folder, { recursive: true, force: true });
}
process.exit(failures === 0 ? 0 : 1);
