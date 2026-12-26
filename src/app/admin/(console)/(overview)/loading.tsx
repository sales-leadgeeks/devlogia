import { ListPageSkeleton } from "@/components/feedback/Skeleton";

/**
 * Only for the pages in this folder, which always exist. A loading state sends the response before
 * the page is known, so a post that does not exist would answer 200 in place of 404.
 */
export default function OverviewLoading() {
  return <ListPageSkeleton />;
}
