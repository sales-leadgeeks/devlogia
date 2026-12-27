/** Why a request got no answer, in a few words: a certificate, a wrong name and a closed port need different remedies. */
export function describeNetworkError(error: unknown, timeoutMs: number) {
  const { name, message, cause } = (error ?? {}) as { name?: string; message?: string; cause?: { code?: string; message?: string } };
  if (name === "TimeoutError") {
    return `no answer within ${timeoutMs / 1000} seconds`;
  }
  return cause?.code ?? cause?.message ?? message ?? "unknown reason";
}
