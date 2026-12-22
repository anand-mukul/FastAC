"use client";
import { useAdminRecords } from "@/components/admin/use-admin-records";

import * as React from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import {
  RefreshCw,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { adminApi, AdminPaymentItem } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { canManageBilling } from "@/lib/permissions";
import { toast } from "sonner";

export default function AdminRefundsPage() {
  const canRefund = canManageBilling(useAuth().user?.role);
  const {records:refunds,refreshing,refresh:fetchRefunds,searchControl,notice} =
    useAdminRecords(adminApi.getRefunds, "Search orders, payments or email");

  const [checkingId, setCheckingId] = React.useState<string | null>(null);



  const handleCheckRefund = React.useCallback(async (paymentId: string) => {
    if (checkingId) return;
    try {
      setCheckingId(paymentId);
      const res = await adminApi.checkRefund(paymentId);
      if (res.reconciled_status === "PENDING") {
        toast.info("Refund is still pending at Razorpay.");
      } else if (res.reconciled_status === "FAILED") {
        toast.warning("Refund failed at Razorpay. Pending lock cleared.");
      } else {
        toast.success(
          res.full_refund_applied
            ? "Full refund confirmed and subscription reconciled."
            : `Refund status updated: ${res.reconciled_status} (₹${(res.refunded_amount / 100).toFixed(2)} refunded).`
        );
      }
      await fetchRefunds();
    } catch {
      toast.error("Couldn’t reconcile refund status. Check Razorpay directly.");
    } finally {
      setCheckingId(null);
    }
  }, [checkingId, fetchRefunds]);

  const columns: ColumnDef<AdminPaymentItem>[] = [
    {
      accessorKey: "provider_order_id",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Order ID" />,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex flex-col">
            <span className="font-mono font-medium text-foreground text-xs">{p.provider_order_id || p.order_id}</span>
            <span className="font-mono text-sm text-muted-foreground">{p.provider_payment_id || "—"}</span>
          </div>
        );
      },
    },
    {
      accessorKey: "user_email",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Customer" />,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <Link
            href={`/admin/users/${p.user_id || ""}`}
            className="text-xs font-mono font-medium text-foreground hover:underline hover:text-primary transition-colors"
          >
            {p.user_email || (p.user_id || "").slice(0, 8)}
          </Link>
        );
      },
    },
    {
      accessorKey: "refunded_amount",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Refunded Amount" />,
      cell: ({ row }) => {
        const amt = (row.original.refunded_amount ?? 0) / 100;
        return (
          <span className="font-mono font-bold text-xs text-warning">
            ₹{amt.toLocaleString()}
          </span>
        );
      },
    },
    {
      accessorKey: "payment_status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({row}) => (
        <Badge variant="outline" className="font-mono text-xs text-warning border-amber-500/20 bg-amber-500/10">
          {row.original.pending_refund ? "PENDING" : row.original.payment_status === "REFUNDED" ? "REFUNDED" : "PARTIAL"}
        </Badge>
      ),
    },
    {
      accessorKey: "provider",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Gateway" />,
      cell: ({ row }) => (
        <span className="font-mono text-xs text-muted-foreground">
          {row.getValue("provider")}
        </span>
      ),
    },
    {
      accessorKey: "created_at",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Date" />,
      cell: ({ row }) => {
        const dt = row.getValue("created_at") as string;
        return <span className="font-mono text-sm text-muted-foreground">{dt ? new Date(dt).toLocaleDateString("en-IN", {timeZone:"Asia/Kolkata"}) : "—"}</span>;
      },
    },
    {
      id: "actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          {canRefund && row.original.pending_refund && (
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={checkingId === row.original.id}
              onClick={() => void handleCheckRefund(row.original.id)}
            >
              {checkingId === row.original.id ? "Checking…" : "Check status"}
            </Button>
          )}
          <Link
            href={`/admin/users/${row.original.user_id}`}
            className="text-link text-xs text-primary font-medium"
          >
            <span>Customer</span>
          </Link>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Refunds"
        description="Review reversed charges and customer disputes."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Refunds" }]}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchRefunds}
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
        data={refunds}
        searchControl={searchControl}
        isLoading={refreshing && !refunds.length}
        exportFilename="fastac_refunds_ledger.csv"
      />
    </div>
  );
}

