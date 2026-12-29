import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const alertVariants = cva(
  "relative w-full rounded-xl border px-4 py-3 text-sm grid has-[>svg]:grid-cols-[calc(var(--spacing)*4)_1fr] grid-cols-[0_1fr] has-[>svg]:gap-x-3 gap-y-0.5 items-start [&>svg]:size-4 [&>svg]:translate-y-0.5 [&>svg]:text-current",
  {
    variants: {
      variant: {
        default: "bg-card text-card-foreground border-border",
        destructive:
          "bg-red-50/90 text-red-950 border-red-200 [&>svg]:text-red-600 *:data-[slot=alert-description]:text-red-900/90 dark:bg-red-950/35 dark:text-red-100 dark:border-red-900/60 dark:[&>svg]:text-red-400 dark:*:data-[slot=alert-description]:text-red-200/90",
        warning:
          "bg-amber-50/90 text-amber-950 border-amber-200/90 [&>svg]:text-amber-600 *:data-[slot=alert-description]:text-amber-900/90 dark:bg-amber-950/30 dark:text-amber-100 dark:border-amber-800/50 dark:[&>svg]:text-amber-400 dark:*:data-[slot=alert-description]:text-amber-200/90",
        success:
          "bg-emerald-50/90 text-emerald-950 border-emerald-200/90 [&>svg]:text-emerald-600 *:data-[slot=alert-description]:text-emerald-900/90 dark:bg-emerald-950/30 dark:text-emerald-100 dark:border-emerald-800/50 dark:[&>svg]:text-emerald-400 dark:*:data-[slot=alert-description]:text-emerald-200/90",
        info:
          "bg-sky-50/90 text-sky-950 border-sky-200/90 [&>svg]:text-sky-600 *:data-[slot=alert-description]:text-sky-900/90 dark:bg-sky-950/30 dark:text-sky-100 dark:border-sky-800/50 dark:[&>svg]:text-sky-400 dark:*:data-[slot=alert-description]:text-sky-200/90",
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
        "col-start-2 line-clamp-1 min-h-4 font-semibold tracking-tight text-sm",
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
        "text-muted-foreground col-start-2 text-xs leading-relaxed [&_p]:leading-relaxed",
        className,
      )}
      {...props}
    />
  );
}

export { Alert, AlertTitle, AlertDescription };
