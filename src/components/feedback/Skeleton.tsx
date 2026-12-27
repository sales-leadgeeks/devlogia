import { cn } from "@/lib/utils";

/** A gray shape in the place of something that is still loading. */
export function Skeleton({ className }: { readonly className?: string }) {
  return <div aria-hidden="true" className={cn("animate-pulse rounded-lg bg-muted motion-reduce:animate-none", className)} />;
}

/** For screen readers, which cannot see gray shapes. */
export function LoadingLabel({ children }: { readonly children: string }) {
  return (
    <p role="status" className="sr-only">
      {children}
    </p>
  );
}

/** A heading and a list, which is what most pages of the console are. */
export function ListPageSkeleton({ rows = 6 }: { readonly rows?: number }) {
  return (
    <div className="space-y-6">
      <LoadingLabel>Loading</LoadingLabel>
      <div className="space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      <Skeleton className="h-9 w-full max-w-md" />
      <div className="space-y-3">
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} className="h-20 w-full rounded-xl" />
        ))}
      </div>
    </div>
  );
}
