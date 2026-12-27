import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { forwardRef } from "react";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 aria-disabled:cursor-default aria-disabled:opacity-60",
  {
    variants: {
      variant: {
        default:
          "bg-foreground text-background shadow-sm hover:-translate-y-0.5 hover:bg-foreground/90 hover:shadow-lg hover:shadow-foreground/10",
        outline:
          "border border-border bg-background text-foreground hover:bg-muted",
        ghost: "hover:bg-muted hover:text-foreground hover:no-underline",
        destructive: "bg-red-600 text-white hover:bg-red-700",
      },
      size: {
        default: "h-10 px-4 py-2",
        sm: "h-9 rounded-md px-3",
        lg: "h-11 rounded-md px-8",
        icon: "h-9 w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** While it works. Clicks do nothing, but unlike a disabled button it keeps the focus. */
    isBusy?: boolean;
  };

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, isBusy, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
        // Enter in a field "clicks" the button of its form, so this stops that as well.
        {...(isBusy ? { "aria-disabled": true, onClick: (event: React.MouseEvent) => event.preventDefault() } : {})}
      />
    );
  },
);

Button.displayName = "Button";

export { Button, buttonVariants };
