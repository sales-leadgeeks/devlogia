/** The first stop of the Tab key. A plain link: the browser then also moves the focus, which the router would not. */
export function SkipLink({ label }: { readonly label: string }) {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded focus:bg-foreground focus:px-4 focus:py-2 focus:text-background"
    >
      {label}
    </a>
  );
}
