/**
 * Signs sessions, preview links and links in emails. Both names are common; `AUTH_SECRET` wins. An
 * empty value counts as missing, because environment templates have those.
 */
export const authSecret = () => process.env.AUTH_SECRET?.trim() || process.env.NEXTAUTH_SECRET?.trim() || undefined;

export function requireAuthSecret() {
  const secret = authSecret();
  if (!secret) {
    throw new Error("AUTH_SECRET or NEXTAUTH_SECRET is not set");
  }
  return secret;
}
