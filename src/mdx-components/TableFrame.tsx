import type { ComponentPropsWithoutRef } from "react";

export type TableProps = ComponentPropsWithoutRef<"table">;

/** A wide table scrolls on its own, also with the keyboard. The page around it keeps its width. */
export function TableFrame({ label, ...props }: TableProps & { readonly label: string }) {
  return (
    <div tabIndex={0} role="region" aria-label={label} className="my-8 overflow-x-auto [&>table]:my-0">
      <table {...props} />
    </div>
  );
}
