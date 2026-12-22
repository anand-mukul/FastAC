import * as React from "react";

import { cn } from "cn";

interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface AdminPageHeaderProps {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  breadcrumbs?: BreadcrumbItem[];
  actions?: React.ReactNode;
  className?: string;
}

export function AdminPageHeader({
  title,
  description,
  badge,
  actions,
  className,
}: AdminPageHeaderProps) {
  return (
    <div
      className={cn(
        "admin-page-title flex flex-wrap items-center justify-between gap-4",
        className
      )}
    >
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          {typeof badge === "string" ? (
            <span className="text-sm text-muted-foreground">
              {badge}
            </span>
          ) : (
            badge
          )}
        </div>

        {description && (
          <p className="text-sm text-muted-foreground max-w-2xl">
            {description}
          </p>
        )}
      </div>

      {actions && (
        <div className="flex flex-wrap items-center gap-2 self-center">
          {actions}
        </div>
      )}
    </div>
  );
}
