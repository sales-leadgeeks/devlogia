export type Split = { readonly platformShare: number; readonly authorShare: number; readonly platformCents: number; readonly authorCents: number };

/** Divides a price without tax. No cent gets lost: the author has what the site does not keep. */
export function splitPrice(cents: number, feeShare: number, hasSeller: boolean): Split {
  const platformShare = hasSeller ? Math.min(Math.max(feeShare, 0), 1) : 1;
  const platformCents = Math.round(cents * platformShare);
  return { platformShare, authorShare: 1 - platformShare, platformCents, authorCents: cents - platformCents };
}
