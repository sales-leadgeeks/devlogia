import Link from "next/link";

import { SearchForm } from "@/components/blog/search-form";
import { NoticePage } from "@/components/feedback/NoticePage";
import { Button } from "@/components/ui/button";

export function PublicNotFound() {
  return (
    <NoticePage
      code="404"
      title="There is nothing at this address"
      actions={
        <>
          <Button asChild>
            <Link href="/blog">Go to the journal</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/">Home</Link>
          </Button>
        </>
      }
    >
      <p>The page may have moved, or the address has a typing error. A search usually finds it:</p>
      <SearchForm className="text-foreground" />
    </NoticePage>
  );
}
