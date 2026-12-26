import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type SearchFormProps = { readonly query?: string; readonly className?: string };

/** Works without JavaScript: it is a plain form that opens the search page. */
export function SearchForm({ query, className }: SearchFormProps) {
  return (
    <form action="/search" role="search" className={className}>
      <div className="flex gap-2">
        <Input
          type="search"
          name="q"
          aria-label="Search articles"
          placeholder="Search articles"
          defaultValue={query}
          maxLength={200}
          className="h-12 rounded-xl bg-background/80 px-4"
        />
        <Button type="submit" className="h-12 rounded-xl px-6">
          Search
        </Button>
      </div>
    </form>
  );
}
