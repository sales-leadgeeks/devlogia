/** The parts of a transactional email. Plain text everywhere: the renderer escapes it. */
export type EmailMessage = {
  readonly subject: string;
  readonly heading: string;
  readonly paragraphs: readonly string[];
  readonly action?: { readonly label: string; readonly url: string };
  /** A list of links, such as the articles of a digest. */
  readonly items?: ReadonlyArray<{ readonly title: string; readonly text: string; readonly url: string }>;
  /** The language of the text, for screen readers. */
  readonly locale?: "en" | "id";
  /** Why somebody gets this and what to do when it was not them. */
  readonly footer: string;
};

export type RenderedEmail = {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
  /** Extra headers, such as `List-Unsubscribe`. */
  readonly headers?: Readonly<Record<string, string>>;
};

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** Renders a message as plain text and as HTML that works in old mail clients and in dark mode. */
export function renderEmail(message: EmailMessage, siteName: string): RenderedEmail {
  const { heading, paragraphs, action, items = [], footer, locale = "en" } = message;
  // A line break in a subject would add headers in transports that build the message themselves.
  const subject = message.subject.replace(/\s+/g, " ").trim();
  const text = [
    heading,
    ...paragraphs,
    ...items.map((item) => [item.title, item.text, item.url].filter(Boolean).join("\n")),
    ...(action ? [`${action.label}:\n${action.url}`] : []),
    `--\n${footer}\n${siteName}`,
  ].join("\n\n");

  const paragraph = (content: string) => `<p style="margin:0 0 16px;white-space:pre-line">${escapeHtml(content)}</p>`;
  const listItem = (item: { title: string; text: string; url: string }) =>
    `<h2 style="margin:24px 0 4px;font-size:18px;line-height:1.4"><a href="${escapeHtml(item.url)}" style="color:#1d4ed8">${escapeHtml(item.title)}</a></h2>${item.text ? paragraph(item.text) : ""}`;
  const html = `<!doctype html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:32px 16px;font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;font-size:16px;line-height:1.6">
<div style="max-width:520px;margin:0 auto">
<p style="margin:0 0 24px;font-weight:600">${escapeHtml(siteName)}</p>
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(heading)}</h1>
${paragraphs.map(paragraph).join("\n")}
${items.map(listItem).join("\n")}
${
  action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#1d4ed8;color:#ffffff;font-weight:600;text-decoration:none">${escapeHtml(action.label)}</a></p>
<p style="margin:0 0 16px;font-size:13px;word-break:break-all">${locale === "id" ? "Atau buka alamat ini" : "Or open this address"}: ${escapeHtml(action.url)}</p>`
    : ""
}
<p style="margin:32px 0 0;padding-top:16px;border-top:1px solid #8884;font-size:13px">${escapeHtml(footer)}</p>
</div>
</body>
</html>`;
  return { subject, text, html };
}
