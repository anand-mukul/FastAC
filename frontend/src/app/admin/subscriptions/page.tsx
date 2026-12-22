"use client";
import { formatAdminDate } from "@/lib/admin-time";
import { useAdminRecords } from "@/components/admin/use-admin-records";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import {
  RefreshCw,
  XCircle,
  AlertTriangle,
  MoreHorizontal,
  UserRound,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { adminApi, AdminSubscriptionItem } from "@/lib/api";

export default function AdminSubscriptionsPage() {
  const router = useRouter();
  const {records:subscriptions,refreshing,refresh:fetchSubscriptions,searchControl,notice} =
    useAdminRecords(adminApi.getSubscriptions, "Search by customer email");

  const [cancelTarget, setCancelTarget] = React.useState<AdminSubscriptionItem | null>(null);
  const [cancelImmediate, setCancelImmediate] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);



  const handleCancelSubscription = async () => {
    if (!cancelTarget) return;
    try {
      setSubmitting(true);
      const result = await adminApi.cancelSubscription(cancelTarget.id, cancelImmediate);
      toast.success(result.message);
      setCancelTarget(null);
      await fetchSubscriptions();
    } catch {
      toast.error("Cancellation was not confirmed. Refresh and check the pass.");
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnDef<AdminSubscriptionItem>[] = [
    {
      accessorKey: "user_email",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Customer" />,
      cell: ({ row }) => {
        const sub = row.original;
        return (
          <div className="flex flex-col">
            <Link
              href={`/admin/users/${sub.user_id}`}
              className="text-xs font-mono font-medium text-foreground hover:underline hover:text-primary transition-colors"
            >
              {sub.user_email}
            </Link>
            <span className="text-sm text-muted-foreground font-mono">ID: {sub.id.slice(0, 8)}...</span>
          </div>
        );
      },
    },
    {
      accessorKey: "plan_name",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Plan" />,
      cell: ({ row }) => {
        const name = (row.getValue("plan_name") as string) || "Unknown plan";
        const cleanName = name.replace("PLAN_", "").replace(/_/g, " ");
        return (
          <Badge variant="outline" className="font-mono text-xs">
            {cleanName}
          </Badge>
        );
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const status = (row.getValue("status") as string).toLowerCase();
        let color = "bg-emerald-500/10 text-success border-emerald-500/20";
        if (status === "cancelled" || status === "canceled" || status === "expired") {
          color = "bg-rose-500/10 text-destructive border-rose-500/20";
        } else if (status === "past_due") {
          color = "bg-amber-500/10 text-warning border-amber-500/20";
        }

        return (
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-mono  font-semibold ${color}`}>
            {status}
          </span>
        );
      },
    },
    {
      accessorKey: "billing_provider",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Provider" />,
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.getValue("billing_provider")}
        </span>
      ),
    },
    {
      accessorKey: "current_period_end",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Period End" />,
      cell: ({ row }) => {
        const end = row.getValue("current_period_end") as string;
        const cancelAtEnd = row.original.cancel_at_period_end;
        return (
          <div className="flex flex-col text-xs font-mono">
            <span className="text-foreground">{end ? new Date(end).toLocaleString("en-IN",{timeZone:"Asia/Kolkata",dateStyle:"medium",timeStyle:"short"}) + " IST" : "—"}</span>
            {cancelAtEnd && (
              <span className="text-xs text-warning font-semibold">Cancels at end</span>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "created_at",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Started" />,
      cell: ({ row }) => {
        const dt = row.getValue("created_at") as string;
        return <span className="text-xs text-muted-foreground">{dt ? formatAdminDate(dt, "date") : "—"}</span>;
      },
    },
    {
      id: "actions",
      cell: ({ row }) => {
        const sub = row.original;
        const canCancel = sub.status.toUpperCase() === "ACTIVE" && sub.plan_id !== "FREE";

        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-7">
                <MoreHorizontal className="size-4" />
                <span className="sr-only">Actions</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="text-xs">Subscription</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => router.push(`/admin/users/${sub.user_id}`)}>
                <UserRound className="mr-2 size-3.5" />
                <span>Customer Profile</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {canCancel && (
                <DropdownMenuItem
                  onClick={() => {
                    setCancelTarget(sub);
                    setCancelImmediate(!!sub.cancel_at_period_end);
                  }}
                  className="text-destructive focus:text-destructive"
                >
                  <XCircle className="mr-2 size-3.5" />
                  <span>{sub.cancel_at_period_end ? "End access now" : "Cancel pass"}</span>
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Subscriptions"
        description="Check plan access, expiry dates and cancellations."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Subscriptions" }]}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchSubscriptions}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        }
      />

      {notice}
      <DataTable
        columns={columns}
        data={subscriptions}
        searchControl={searchControl}
        isLoading={refreshing && !subscriptions.length}
        exportFilename="fastac_subscriptions_export.csv"
      />

      {/* Cancel Dialog */}
      <Dialog open={cancelTarget !== null} onOpenChange={(open) => !open && setCancelTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-4 text-destructive" />
              <span>Cancel Customer Subscription</span>
            </DialogTitle>
            <DialogDescription>
              <strong>{cancelTarget?.user_email}</strong>{" "}
              {cancelImmediate ? "will lose access immediately." : "will keep access until the pass expires."} This does not issue a refund.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                disabled={!!cancelTarget?.cancel_at_period_end} checked={cancelImmediate}
                onChange={(e) => setCancelImmediate(e.target.checked)}
                className="rounded border-border"
              />
              <span className="text-foreground font-medium">End access now</span>
            </label>
            <p className="text-sm text-muted-foreground">
              If unchecked, the user retains access until the end of their current paid period.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setCancelTarget(null)}>
              Dismiss
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={submitting}
              onClick={handleCancelSubscription}
            >
              {submitting ? "Canceling..." : "Confirm Cancellation"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
