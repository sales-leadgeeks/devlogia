import { mkdtemp, readdir, rm } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, test } from "vitest";

import { POST as upload } from "@/app/api/uploadthing/route";
import { GET as serveUpload } from "@/app/uploads/[...path]/route";
import { configureStorage } from "@/lib/storage";

import { createUser, prisma } from "./helpers/fixtures";
import { call } from "./helpers/request";
import { signIn } from "./helpers/session";

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "devlogia-uploads-"));
  configureStorage({ driver: "local", localUploadDir: directory });
});
afterEach(async () => {
  configureStorage({});
  await rm(directory, { recursive: true, force: true });
});

const png = () => sharp({ create: { width: 8, height: 4, channels: 3, background: "#123456" } }).png().toBuffer();
const storedFiles = async () =>
  (await readdir(directory, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());

async function uploadFile(content: Buffer | string, name: string, type: string) {
  const form = new FormData();
  form.set("file", new File([content as BlobPart], name, { type }));
  const response = await upload(new Request("https://devlogia.test/api/uploadthing", { method: "POST", body: form }));
  return { status: response.status, body: await response.json() };
}

describe("uploading a file", () => {
  test("needs the media permission", async () => {
    expect((await uploadFile(await png(), "a.png", "image/png")).status).toBe(401);
    signIn(await createUser("viewer"));
    expect((await uploadFile(await png(), "a.png", "image/png")).status).toBe(403);
    expect(await storedFiles()).toHaveLength(0);
  });

  test("stores what the file is, not what the client says", async () => {
    const writer = await createUser("writer");
    signIn(writer);

    const { status, body } = await uploadFile(await png(), "../../evil_photo.html", "text/html");
    expect(status).toBe(200);
    const [file] = body.files;
    expect(file).toMatchObject({ mimeType: "image/png", width: 8, height: 4 });
    expect(file.url).toMatch(/^\/uploads\/\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.png$/);
    expect(await prisma.media.findUniqueOrThrow({ where: { id: file.id } })).toMatchObject({
      ownerId: writer.id,
      width: 8,
      height: 4,
      blurDataUrl: expect.stringMatching(/^data:image\/webp;base64,/),
    });

    const served = await call(serveUpload, { params: { path: file.url.split("/").slice(2) } });
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(served.headers.get("x-content-type-options")).toBe("nosniff");
  });

  test.each([
    ["an SVG labelled PNG", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', "x.png", "image/png"],
    ["HTML labelled text", "<html><script>alert(1)</script></html>", "x.txt", "text/plain"],
  ])("refuses %s", async (_label, content, name, type) => {
    signIn(await createUser("writer"));
    const { status, body } = await uploadFile(content, name, type);
    expect(status).toBe(415);
    expect(body.code).toBe("unsupported_media_type");
    expect(await storedFiles()).toHaveLength(0);
  });

  test("rejects oversized and missing files", async () => {
    signIn(await createUser("writer"));
    configureStorage({ driver: "local", localUploadDir: directory, maxFileSizeBytes: 100 });
    expect((await uploadFile("x".repeat(101), "a.txt", "text/plain")).status).toBe(413);
    expect((await uploadFile("x".repeat(70_000), "a.txt", "text/plain")).status).toBe(413);
    expect((await call(upload, { method: "POST" })).status).toBe(400);
  });

  test("reports a storage outage instead of pretending on local disk", async () => {
    signIn(await createUser("writer"));
    const s3 = { endpoint: "http://127.0.0.1:1", region: "auto", bucket: "b", accessKeyId: "i", secretAccessKey: "k", publicUrl: "" };
    configureStorage({ driver: "s3", s3, localUploadDir: directory });
    const { status, body } = await uploadFile(await png(), "a.png", "image/png");
    expect(status).toBe(502);
    expect(JSON.stringify(body)).not.toContain("127.0.0.1");
    expect(await storedFiles()).toHaveLength(0);
  });
});

describe("importing from a URL", () => {
  test("never contacts internal addresses", async () => {
    signIn(await createUser("editor"));
    let hits = 0;
    const server = http.createServer((_request, response) => {
      hits += 1;
      response.end("internal");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;

    const answers = [];
    for (const url of [
      `http://127.0.0.1:${port}/`,
      `http://localhost:${port}/`,
      `http://[::ffff:127.0.0.1]:${port}/`,
      `http://2130706433:${port}/`,
      "http://169.254.169.254/latest/meta-data/",
    ]) {
      answers.push(await call(upload, { body: { url } }));
    }
    server.close();

    expect(hits).toBe(0);
    // The same answer every time, so it says nothing about what exists.
    expect(answers.map((answer) => answer.status)).toEqual([400, 400, 400, 400, 400]);
    expect(new Set(answers.map((answer) => answer.body.error)).size).toBe(1);
  });

  test.each(["ftp://example.com/a.png", "file:///etc/passwd", "javascript:alert(1)", "", 42])(
    "rejects %s as input",
    async (url) => {
      signIn(await createUser("editor"));
      expect((await call(upload, { body: { url } })).status).toBe(400);
    },
  );
});

describe("serving local uploads", () => {
  test("supports byte ranges and hides everything else", async () => {
    signIn(await createUser("editor"));
    const { body } = await uploadFile("0123456789", "digits.txt", "text/plain");
    const params = { path: body.files[0].url.split("/").slice(2) };

    const part = await call(serveUpload, { params, headers: { Range: "bytes=2-4" } });
    expect([part.status, part.body, part.headers.get("content-range")]).toEqual([206, "234", "bytes 2-4/10"]);
    expect((await call(serveUpload, { params, headers: { Range: "bytes=-3" } })).body).toBe("789");
    expect((await call(serveUpload, { params, headers: { Range: "bytes=50-" } })).status).toBe(416);

    for (const attempt of [["..", "package.json"], ["2026-01-01", "missing.png"], ["2026-01-01"], ["a.html"]]) {
      expect((await call(serveUpload, { params: { path: attempt } })).status).toBe(404);
    }
  });
});
