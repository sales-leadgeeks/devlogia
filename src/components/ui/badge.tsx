import { cn } from "@/lib/utils";

type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  variant?: "default" | "success" | "info" | "warning" | "danger";
};

/** Text and background keep a contrast of at least 4.5:1 in both themes. */
const badgeStyles: Record<NonNullable<BadgeProps["variant"]>, string> = {
  default: "bg-muted text-foreground",
  success: "bg-emerald-600/10 text-emerald-800 dark:text-emerald-300",
  info: "bg-sky-600/10 text-sky-800 dark:text-sky-300",
  warning: "bg-amber-500/15 text-amber-900 dark:text-amber-200",
  danger: "bg-red-600/10 text-red-800 dark:text-red-300",
};

export function Badge({ className, variant = "default", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
        badgeStyles[variant],
        className,
      )}
      {...props}
    />
  );
}
