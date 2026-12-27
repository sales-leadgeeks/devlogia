/**
 * How Stripe counts, from https://docs.stripe.com/currencies. `Intl` is no help here: it writes
 * rupiah without decimals, and Stripe still counts them in hundredths.
 */
const WITHOUT_DECIMALS = new Set(["bif", "clp", "djf", "gnf", "jpy", "kmf", "krw", "mga", "pyg", "rwf", "vnd", "vuv", "xaf", "xof", "xpf"]);
const WITH_THREE = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);

function decimalsOf(currency: string) {
  const code = currency.toLowerCase();
  return WITHOUT_DECIMALS.has(code) ? 0 : WITH_THREE.has(code) ? 3 : 2;
}

/** "12.50" */
export const toDecimal = (cents: number, currency: string) => (cents / 10 ** decimalsOf(currency)).toFixed(decimalsOf(currency));

/** "$12.50" */
export const formatMoney = (cents: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency: currency.toUpperCase() }).format(cents / 10 ** decimalsOf(currency));

/** The smallest unit of "12.50", or null when the text is not an amount. */
export function parseMoney(text: string, currency: string): number | null {
  const value = Number(text.trim().replace(",", "."));
  return text.trim() && Number.isFinite(value) && /^[a-z]{3}$/i.test(currency) ? Math.round(value * 10 ** decimalsOf(currency)) : null;
}
