type Provider = {
  readonly name: string;
  /** Makes the service agree with us about one address. Throws when it does not take the change. */
  sync(email: string, isActive: boolean): Promise<void>;
};

const TIMEOUT_MS = 10_000;

type Call = { readonly method: string; readonly url: string; readonly body: object };

function createClient(name: string, authorization: string) {
  return async ({ method, url, body }: Call, accepted: (status: number) => boolean) => {
    const response = await fetch(url, {
      method,
      headers: { Authorization: authorization, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok && !accepted(response.status)) {
      // Without the answer: it may repeat the address.
      throw new Error(`${name} answered ${response.status}`);
    }
    return response.ok;
  };
}

function buttondown(apiKey: string): Provider {
  const call = createClient("Buttondown", `Token ${apiKey}`);
  const list = "https://api.buttondown.email/v1/subscribers";
  return {
    name: "buttondown",
    async sync(email, isActive) {
      const one = `${list}/${encodeURIComponent(email)}`;
      if (!isActive) {
        await call({ method: "PATCH", url: one, body: { type: "unsubscribed" } }, (status) => status === 404);
        return;
      }
      // "regular" because the address is confirmed already. 400 and 409 mean that it is known.
      const isNew = await call(
        { method: "POST", url: list, body: { email_address: email, type: "regular" } },
        (status) => status === 400 || status === 409,
      );
      if (!isNew) {
        await call({ method: "PATCH", url: one, body: { type: "regular" } }, () => false);
      }
    },
  };
}

function resend(apiKey: string, audienceId: string): Provider {
  const call = createClient("Resend", `Bearer ${apiKey}`);
  const list = `https://api.resend.com/audiences/${encodeURIComponent(audienceId)}/contacts`;
  return {
    name: "resend",
    async sync(email, isActive) {
      const isKnown = await call(
        { method: "PATCH", url: `${list}/${encodeURIComponent(email)}`, body: { unsubscribed: !isActive } },
        (status) => status === 404,
      );
      if (!isKnown && isActive) {
        await call({ method: "POST", url: list, body: { email, unsubscribed: false } }, () => false);
      }
    },
  };
}

/** The external service that gets a copy of the subscribers, or null. The emails themselves come from us. */
export function newsletterProvider(): Provider | null {
  const { NEWSLETTER_PROVIDER, BUTTONDOWN_API_KEY, RESEND_API_KEY, RESEND_AUDIENCE_ID } = process.env;
  switch (NEWSLETTER_PROVIDER?.trim().toLowerCase()) {
    case "buttondown":
      return BUTTONDOWN_API_KEY ? buttondown(BUTTONDOWN_API_KEY) : null;
    case "resend":
      return RESEND_API_KEY && RESEND_AUDIENCE_ID ? resend(RESEND_API_KEY, RESEND_AUDIENCE_ID) : null;
    default:
      return null;
  }
}
