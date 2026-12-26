import Link from "next/link";

import { NoticePage } from "@/components/feedback/NoticePage";
import { Button } from "@/components/ui/button";

export default function ConsoleNotFound() {
  return (
    <NoticePage
      code="404"
      title="This does not exist"
      actions={
        <>
          <Button asChild>
            <Link href="/admin/posts">All posts</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/admin/dashboard">Dashboard</Link>
          </Button>
        </>
      }
    >
      <p>Somebody may have deleted it, or it belongs to somebody else and your role does not include it.</p>
    </NoticePage>
  );
}
