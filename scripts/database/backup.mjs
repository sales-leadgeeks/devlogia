#!/usr/bin/env node
/**
 * Backs up the database in DATABASE_URL, or fills an empty one from a backup:
 *
 *   node scripts/database/backup.mjs backup  [--out <folder>]
 *   node scripts/database/backup.mjs restore --file <backup.sql.gz>
 *
 * Needs `mysqldump` and `mysql`. With --container <name> they run inside that Docker container, for
 * a database that runs there. Uploads and the keys in the environment are not part of a backup, see
 * docs/BACKUP_RESTORE.md.
 */
import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Transform, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createGunzip, createGzip } from "node:zlib";

/** The last line of a complete dump. Without it the rest of the database is missing. */
const TRAILER = "-- Dump completed";

function connection(address, container) {
  const url = new URL(address);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (url.protocol !== "mysql:" || !database) {
    throw new Error("DATABASE_URL has to look like mysql://user:password@host:3306/database");
  }
  const [host, port] = container ? ["127.0.0.1", "3306"] : [url.hostname, url.port || "3306"];
  return { database, password: decodeURIComponent(url.password), args: [`--host=${host}`, `--port=${port}`, "--protocol=TCP", `--user=${decodeURIComponent(url.username)}`, "--max-allowed-packet=1G"] };
}

/** The password goes through the environment, because everybody can see the arguments of a program. */
function start(tool, args, { password, container }, stdio) {
  const [command, all] = container ? ["docker", ["exec", "--interactive", "--env", "MYSQL_PWD", container, tool, ...args]] : [tool, args];
  const child = spawn(command, all, { env: { ...process.env, MYSQL_PWD: password }, stdio });
  // From the start: a program that fails at once is gone before its output has been read.
  const finished = new Promise((resolve, reject) => {
    child.on("error", (error) => reject(new Error(error.code === "ENOENT" ? `${command} is not installed` : error.message)));
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`${tool} ended with code ${code}`))));
  });
  finished.catch(() => {});
  return { child, finished };
}

/** Passes everything on and remembers how it ends. */
function watchEnd() {
  let end = "";
  const stream = new Transform({
    transform(chunk, _encoding, done) {
      end = (end + chunk.toString("latin1")).slice(-200);
      done(null, chunk);
    },
  });
  return { stream, isComplete: () => end.includes(TRAILER) };
}

export async function backup(address, folder, { container } = {}) {
  const { database, password, args } = connection(address, container);
  await mkdir(folder, { recursive: true });
  const name = `devlogia-backup-${new Date().toISOString().replace(/[:T]/g, "-").split(".")[0]}.sql.gz`;
  const file = path.join(folder, name);
  // Only a complete backup gets the name of one.
  const unfinished = `${file}.unfinished`;
  const dump = start(
    "mysqldump",
    // One consistent state without locking anybody out. The other options avoid rights that managed databases do not give.
    [...args, "--single-transaction", "--quick", "--routines", "--triggers", "--no-tablespaces", "--set-gtid-purged=OFF", "--skip-column-statistics", database],
    { password, container },
    ["ignore", "pipe", "inherit"],
  );
  const end = watchEnd();
  try {
    await pipeline(dump.child.stdout, end.stream, createGzip(), createWriteStream(unfinished));
    await dump.finished;
    if (!end.isComplete()) {
      throw new Error("The dump is not complete");
    }
    await rename(unfinished, file);
  } catch (error) {
    await rm(unfinished, { force: true });
    throw error;
  }
  return { file, bytes: (await stat(file)).size };
}

async function countTables(database, args, options) {
  const query = start("mysql", [...args, "--batch", "--skip-column-names", "--execute=SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = DATABASE()", database], options, ["ignore", "pipe", "inherit"]);
  let text = "";
  query.child.stdout.on("data", (chunk) => (text += chunk));
  await query.finished;
  return Number(text.trim());
}

export async function restore(address, file, { container } = {}) {
  const { database, password, args } = connection(address, container);
  const options = { password, container };
  const unpack = () => (file.endsWith(".gz") ? [createReadStream(file), createGunzip()] : [createReadStream(file)]);

  // Read it once before anything changes.
  const end = watchEnd();
  await pipeline(...unpack(), end.stream, new Writable({ write: (_chunk, _encoding, done) => done() }));
  if (!end.isComplete()) {
    throw new Error(`${file} is not a complete backup`);
  }
  // Tables that are newer than the backup would stay, and the next migration would fail because of them.
  if ((await countTables(database, args, options)) > 0) {
    throw new Error(`The database "${database}" is not empty. Create a new one, restore into it, and point DATABASE_URL there. The old one stays as it is.`);
  }
  const load = start("mysql", [...args, database], options, ["pipe", "inherit", "inherit"]);
  await Promise.all([pipeline(...unpack(), load.child.stdin), load.finished]).catch(async (error) => {
    // The reason is in what mysql says, not in the pipe that broke.
    await load.finished;
    throw error;
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    process.loadEnvFile();
  } catch {
    // Everything may come from the environment.
  }
  const { positionals, values } = parseArgs({
    args: process.argv.slice(2).filter((value) => value !== "--"),
    allowPositionals: true,
    options: { out: { type: "string", default: "backups" }, file: { type: "string" }, container: { type: "string" } },
  });
  try {
    const address = process.env.DATABASE_URL;
    if (!address) {
      throw new Error("DATABASE_URL is not set");
    }
    if (positionals[0] === "backup") {
      const { file, bytes } = await backup(address, path.resolve(values.out), values);
      console.log(`Backup complete: ${file} (${Math.round(bytes / 1024)} KiB)`);
    } else if (positionals[0] === "restore" && values.file) {
      await restore(address, path.resolve(values.file), values);
      console.log(`Restored ${values.file}. Next: prisma migrate deploy, in case the backup is older than the code.`);
    } else {
      throw new Error("Usage: backup.mjs backup [--out <folder>] | restore --file <backup> [--container <name>]");
    }
  } catch (error) {
    console.error(`FAILED: ${error.message}`);
    process.exitCode = 1;
  }
}
