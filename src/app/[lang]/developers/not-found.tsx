import Link from "next/link";

import { NoticePage } from "@/components/feedback/NoticePage";
import { Button } from "@/components/ui/button";

export default function DevelopersNotFound() {
  return (
    <NoticePage
      code="404"
      title="This guide does not exist"
      actions={
        <Button asChild>
          <Link href="/developers">Developer portal</Link>
        </Button>
      }
    >
      <p>It may have been renamed. The navigation lists every guide and tool.</p>
    </NoticePage>
  );
}
