import type { HTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { InfoTip } from "./tooltip";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-border bg-surface shadow-card", className)} {...props} />;
}

export function CardHeader({
  title,
  description,
  action,
  tip,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  tip?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start justify-between gap-4 px-5 pt-5", className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h3 className="text-[15px] font-semibold tracking-tight text-fg">{title}</h3>
          {tip && <InfoTip text={tip} />}
        </div>
        {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("p-5", className)} {...props} />;
}
