"use client";
import { paymentTotals, formatPaise } from "@/lib/reporting";

import * as React from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import {
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { paymentsApi, CustomerPaymentItem } from "@/lib/api";
import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function CustomerBillingPage() {
  const [payments, setPayments] = React.useState<CustomerPaymentItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  const [failed, setFailed] = React.useState(false);
  const fetchPayments = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const data = await paymentsApi.getHistory();
      setPayments(data);
      setFailed(false);
    } catch (err) {
      setFailed(true);
      console.error("Failed to load payment history:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchPayments());
  }, [fetchPayments]);

  const {captured, pending} = paymentTotals(payments);
  const columns: ColumnDef<CustomerPaymentItem>[] = [
    {
      accessorKey: "provider_order_id",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Order Reference" />,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex flex-col">
            <span className="font-mono font-medium text-sm text-foreground">{p.provider_order_id}</span>
            {p.provider_payment_id && (
              <span className="font-mono text-sm text-muted-foreground">{p.provider_payment_id}</span>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "amount",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
      cell: ({ row }) => {
        const amountPaise = row.getValue("amount") as number;
        const rupees = formatPaise(amountPaise);
        return <span className="font-mono font-bold text-sm text-foreground">{rupees}</span>;
      },
    },
    {
      accessorKey: "payment_status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const status = (row.getValue("payment_status") as string).toLowerCase();
        let color = "bg-emerald-500/10 text-success border-emerald-500/20";
        if (status === "failed") color = "bg-rose-500/10 text-destructive border-rose-500/20";
        else if (status === "refunded") color = "bg-amber-500/10 text-warning border-amber-500/20";
        else if (status === "created") color = "bg-muted text-muted-foreground border-border";

        return (
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-mono  font-semibold ${color}`}>
            {status}
          </span>
        );
      },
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
        return <span className="font-mono text-sm text-muted-foreground">{dt ? new Date(dt).toLocaleString() : "—"}</span>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Billing & Receipts</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Audit your order history, verified Razorpay payment references, and transaction timestamps.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchPayments}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
          <Link
            href="/dashboard/subscription"
            className={cn(buttonVariants({ size: "sm" }), "h-8 gap-1.5 text-xs shadow-xs")}
          >
            <Sparkles className="size-3.5" />
            <span>Manage Plan</span>
          </Link>
        </div>
      </div>

      {failed ? <p role="alert">Payment history unavailable. Use Refresh to retry.</p> : <>
      {/* Financial Summary Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-card p-4 space-y-1">
          <span className="text-sm text-muted-foreground font-medium">Captured payments</span>
          <p className="text-2xl font-semibold tabular-nums text-foreground">{loading ? "…" : formatPaise(captured)}</p>
          <span className="text-sm text-muted-foreground">{loading ? "Loading orders…" : formatPaise(pending) + " pending capture"}</span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-1">
          <span className="text-sm text-muted-foreground font-medium">Recorded Transactions</span>
          <p className="text-2xl font-semibold tabular-nums text-foreground">{loading ? "…" : payments.length}</p>
          <span className="text-sm text-muted-foreground">Order receipts in ledger</span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-1">
          <span className="text-sm text-muted-foreground font-medium">Billing Processor</span>
          <div className="flex items-center gap-1.5 text-foreground font-mono font-bold text-lg pt-0.5">
            <ShieldCheck className="size-4 text-success" />
            <span>Razorpay Gateway</span>
          </div>
          <span className="text-sm text-muted-foreground">Direct signature verification</span>
        </div>
      </div>

      {/* Table */}
      <DataTable
        columns={columns}
        data={payments}
        searchKey="provider_order_id"
        searchPlaceholder="Filter receipts by order ID..."
        isLoading={loading}
        exportFilename="fastac_my_receipts.csv"
      />
      </>}
    </div>
  );
}

