import type { Metadata } from "next";

import { PageHeader } from "@/components/admin/PageHeader";
import { DatabaseNotice } from "@/components/admin/DatabaseNotice";
import { CursorNav, EmptyList, ListSearch } from "@/components/admin/list-controls";
import { MediaLibrary } from "@/components/admin/MediaLibrary";
import { readListParams, type ListSearchParams } from "@/lib/admin/list-params";
import { requirePageAccess } from "@/lib/auth/page-guard";
import { listMedia } from "@/lib/cms/media";
import { isDatabaseEnabled } from "@/lib/prisma";
import { buildMetadata } from "@/lib/seo";

export const metadata: Metadata = buildMetadata({
  title: "Media library",
  description: "Search, reuse, and maintain uploaded media assets.",
});

const PAGE_SIZE = 24;

export default async function MediaPage({ searchParams }: { readonly searchParams: ListSearchParams }) {
  const { user, scope } = await requirePageAccess("media:view");
  if (!isDatabaseEnabled) {
    return <DatabaseNotice title="Media unavailable" />;
  }

  const { search, cursor, href } = await readListParams(searchParams, "/admin/media");
  const { media, nextCursor } = await listMedia({
    search,
    ownerId: scope === "own" ? user.id : undefined,
    cursor,
    limit: PAGE_SIZE,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Media library"
        actions={
          <>
            <ListSearch label="Search media" placeholder="Alt text, path or type" query={search} />
          </>
        }
      >
        {scope === "own" ? "Files you uploaded." : "Every uploaded file."} Images get their description for readers
        here.
      </PageHeader>
      {media.length > 0 ? (
        <MediaLibrary
          media={media.map(({ id, path, mimeType, sizeBytes, publicUrl, alt, unused, width, height }) => ({
            id,
            path,
            mimeType,
            sizeBytes,
            publicUrl,
            alt,
            unused,
            width,
            height,
          }))}
        />
      ) : (
        <EmptyList>
          {search ? "No media matches your search." : "Nothing here yet. Images you add to a post appear here."}
        </EmptyList>
      )}
      <CursorNav cursor={cursor} nextCursor={nextCursor} href={href} />
    </div>
  );
}
