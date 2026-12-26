import type { ReactNode } from "react";

type AuthCardProps = { readonly title: string; readonly description?: ReactNode; readonly children: ReactNode };

/** The heading every page for signed-out people starts with. */
export function AuthCard({ title, description, children }: AuthCardProps) {
  return (
    <div className="space-y-7">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-[-0.035em]">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function FormError({ children }: { readonly children: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      {children}
    </p>
  ) : null;
}
