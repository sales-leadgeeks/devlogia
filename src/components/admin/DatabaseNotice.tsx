/** Shown instead of an admin page when the site runs without a database. */
export function DatabaseNotice({ title }: { readonly title: string }) {
  return (
    <div className="space-y-2 rounded-xl border border-dashed border-border bg-muted/40 p-6 text-sm text-muted-foreground">
      <p className="font-medium text-foreground">{title}</p>
      <p>
        Set the <code>DATABASE_URL</code> environment variable and restart the application.
      </p>
    </div>
  );
}
