/** The query string of an admin list: `?q=…&status=…&cursor=…`. */
export type ListSearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function readListParams(searchParams: ListSearchParams, pathname: string) {
  const params = await searchParams;
  const read = (name: string) => (typeof params[name] === "string" ? params[name].trim().slice(0, 500) : "");
  const search = read("q").slice(0, 200);

  return {
    read,
    /** One of the allowed values, or null. */
    readChoice: <T extends string>(name: string, choices: readonly T[]): T | null =>
      choices.find((choice) => choice === read(name)) ?? null,
    search,
    cursor: read("cursor") || null,
    /** A link to the same list with other filters. Leaves out empty values and starts at the first page. */
    href(filters: Record<string, string | null | undefined>) {
      const entries = Object.entries({ q: search, ...filters }).flatMap(([name, value]) => (value ? [[name, value]] : []));
      return entries.length > 0 ? `${pathname}?${new URLSearchParams(entries)}` : pathname;
    },
  };
}
