import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const alertVariants = cva(
  "relative w-full rounded-lg border px-3.5 py-2.5 text-xs grid has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] grid-cols-[0_1fr] has-[>svg]:gap-x-2.5 gap-y-0.5 items-start [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current",
  {
    variants: {
      variant: {
        default: "bg-card text-foreground border-border",
        destructive:
          "bg-[var(--diff-missing-bg)] text-[var(--diff-missing-fg)] border-[var(--diff-missing-border)] [&>svg]:text-[var(--diff-missing-fg)] *:data-[slot=alert-description]:text-red-900 dark:*:data-[slot=alert-description]:text-red-200",
        warning:
          "bg-[var(--diff-surplus-bg)] text-[var(--diff-surplus-fg)] border-[var(--diff-surplus-border)] [&>svg]:text-[var(--diff-surplus-fg)] *:data-[slot=alert-description]:text-amber-900 dark:*:data-[slot=alert-description]:text-amber-200",
        success:
          "bg-emerald-50 text-emerald-900 border-emerald-200 [&>svg]:text-emerald-600 *:data-[slot=alert-description]:text-emerald-900/90 dark:bg-emerald-950/30 dark:text-emerald-200 dark:border-emerald-900 dark:[&>svg]:text-emerald-400 dark:*:data-[slot=alert-description]:text-emerald-200/90",
        info:
          "bg-card text-foreground border-border [&>svg]:text-muted-foreground *:data-[slot=alert-description]:text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Alert({
  className,
  variant,
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return (
    <div
      data-slot="alert"
      role="alert"
      className={cn(alertVariants({ variant }), className)}
      {...props}
    />
  );
}

function AlertTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-title"
      className={cn(
        "col-start-2 line-clamp-1 min-h-4 font-medium tracking-tight text-xs",
        className,
      )}
      {...props}
    />
  );
}

function AlertDescription({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="alert-description"
      className={cn(
        "text-muted-foreground col-start-2 text-xs leading-relaxed select-text [&_p]:leading-relaxed",
        className,
      )}
      {...props}
    />
  );
}

export { Alert, AlertTitle, AlertDescription };
