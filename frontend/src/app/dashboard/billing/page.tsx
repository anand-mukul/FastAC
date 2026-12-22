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
  const [checking, setChecking] = React.useState("");
  const [notice, setNotice] = React.useState("");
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

  async function checkPayment(order: string) {
    if (checking) return;
    setChecking(order);
    setNotice("Checking the order with Razorpay…");
    try {
      const {status} = await paymentsApi.check(order);
      const messages = {
        ACTIVE: "Payment confirmed. Your pass is active.",
        PREVIOUS: "Payment confirmed. This pass has ended or was replaced.",
        REFUNDED: "This payment was refunded.",
        REVIEW: "Payment recorded. Contact support with this order reference before paying again.",
        PENDING: "Payment is pending. Don’t pay again. Check back in a few minutes.",
        UNPAID: "No completed payment yet. If debited, don’t pay again. Check back in a few minutes.",
      };
      setNotice(order + " · " + messages[status]);
      await fetchPayments();
    } catch {
      setNotice("We couldn’t confirm this payment. If debited, don’t pay again. Retry later or contact support with " + order + ".");
    } finally {
      setChecking("");
    }
  }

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
            {p.payment_status !== "REFUNDED" && <button type="button" disabled={!!checking}
              className="w-fit py-1 text-xs font-medium text-primary underline underline-offset-4"
              onClick={() => void checkPayment(p.provider_order_id)}>
              {checking === p.provider_order_id ? "Checking…" : "Check payment"}
            </button>}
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
        return <span className="font-mono font-bold text-sm text-foreground">{rupees}
          {!!row.original.refunded_amount && <span className="block font-normal">{formatPaise(row.original.refunded_amount)} refunded</span>}
        </span>;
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
        return <span className="font-mono text-sm text-muted-foreground">{dt ? new Date(dt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST" : "—"}</span>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/80">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight">Billing history</h1>
          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
            Paid but missing a pass? Choose “Check payment” beside your order before paying again.
          </p>
        </div>
        <div className="flex items-center gap-2 self-start sm:self-auto flex-wrap">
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
          <span className="text-sm text-muted-foreground font-medium">Paid after refunds</span>
          <p className="text-2xl font-semibold tabular-nums text-foreground">{loading ? "…" : formatPaise(captured)}</p>
          <span className="text-sm text-muted-foreground">{loading ? "Loading orders…" : formatPaise(pending) + " pending capture"}</span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-1">
          <span className="text-sm text-muted-foreground font-medium">Orders</span>
          <p className="text-2xl font-semibold tabular-nums text-foreground">{loading ? "…" : payments.length}</p>
          <span className="text-sm text-muted-foreground">All payment attempts</span>
        </div>

        <div className="rounded-xl border border-border bg-card p-4 space-y-1">
          <span className="text-sm text-muted-foreground font-medium">Payment provider</span>
          <div className="flex items-center gap-1.5 text-foreground font-mono font-bold text-lg pt-0.5">
            <ShieldCheck className="size-4 text-success" />
            <span>Razorpay</span>
          </div>
          <span className="text-sm text-muted-foreground">Payments verified by FastAC</span>
        </div>
      </div>

      {/* Table */}
      {notice && <p role="status" className="break-words rounded-lg border p-3 text-sm">{notice}{" "}
        <Link className="underline" href="/contact">Contact support</Link>
      </p>}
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

