/**
 * Detects a file's type from its bytes. Names and MIME types sent by a client are claims, not
 * facts, so nothing here looks at them. Formats that can carry script (SVG, HTML, XML) are never
 * recognized, which means they are never accepted, whatever the allowlist says.
 */
export type FileType = { readonly mimeType: string; readonly extension: string };

const type = (mimeType: string, extension: string): FileType => ({ mimeType, extension });

const ascii = (buffer: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...buffer.subarray(start, start + length));

const startsWith = (buffer: Uint8Array, bytes: readonly number[]) =>
  buffer.length >= bytes.length && bytes.every((byte, index) => buffer[index] === byte);

function detectIsoMedia(buffer: Uint8Array): FileType | null {
  const brand = ascii(buffer, 8, 4);
  if (brand === "avif" || brand === "avis") return type("image/avif", "avif");
  if (brand === "qt  ") return type("video/quicktime", "mov");
  if (brand === "M4A " || brand === "M4B ") return type("audio/mp4", "m4a");
  // HEIC and similar image brands cannot be decoded here, so they stay unsupported.
  if (/^(isom|iso[2-9]|mp4[12]|avc1|M4V |dash|MSNV)$/.test(brand)) return type("video/mp4", "mp4");
  return null;
}

function isMpegAudioFrame(buffer: Uint8Array) {
  if (buffer.length < 4 || buffer[0] !== 0xff || (buffer[1] & 0xe0) !== 0xe0) return false;
  const version = (buffer[1] >> 3) & 0b11;
  const layer = (buffer[1] >> 1) & 0b11;
  const bitrate = buffer[2] >> 4;
  return version !== 0b01 && layer === 0b01 && bitrate !== 0 && bitrate !== 0b1111;
}

/** Plain text only: valid UTF-8, no control characters, and nothing that starts like markup. */
function isPlainText(buffer: Uint8Array) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return false;
  }
  return text.trim().length > 0 && !/[\u0000-\u0008\u000e-\u001f]/.test(text) && !text.trimStart().startsWith("<");
}

export function detectFileType(buffer: Uint8Array): FileType | null {
  if (startsWith(buffer, [0xff, 0xd8, 0xff])) return type("image/jpeg", "jpg");
  if (startsWith(buffer, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return type("image/png", "png");
  if (/^GIF8[79]a$/.test(ascii(buffer, 0, 6))) return type("image/gif", "gif");
  if (ascii(buffer, 0, 4) === "RIFF") {
    if (ascii(buffer, 8, 4) === "WEBP") return type("image/webp", "webp");
    if (ascii(buffer, 8, 4) === "WAVE") return type("audio/wav", "wav");
    return null;
  }
  if (ascii(buffer, 4, 4) === "ftyp") return detectIsoMedia(buffer);
  if (startsWith(buffer, [0x1a, 0x45, 0xdf, 0xa3])) {
    return ascii(buffer, 0, 64).includes("webm") ? type("video/webm", "webm") : null;
  }
  if (ascii(buffer, 0, 4) === "OggS") return type("audio/ogg", "ogg");
  if (ascii(buffer, 0, 4) === "fLaC") return type("audio/flac", "flac");
  if (ascii(buffer, 0, 3) === "ID3" || isMpegAudioFrame(buffer)) return type("audio/mpeg", "mp3");
  if (ascii(buffer, 0, 5) === "%PDF-") return type("application/pdf", "pdf");
  if (isPlainText(buffer)) return type("text/plain", "txt");
  return null;
}
