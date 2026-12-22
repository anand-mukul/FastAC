"use client";
import { formatAdminDate } from "@/lib/admin-time";
import { useAdminRecords } from "@/components/admin/use-admin-records";
import { useAuth } from "@/lib/auth-context";
import { canManageBilling } from "@/lib/permissions";
import { toast } from "sonner";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import {
  RefreshCw,
  RotateCcw,
  MoreHorizontal,
  UserRound,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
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
import { adminApi, AdminPaymentItem } from "@/lib/api";

export default function AdminPaymentsPage() {
  const router = useRouter();
  const canRefund = canManageBilling(useAuth().user?.role);
  const {records:payments,refreshing,refresh:fetchPayments,searchControl,notice} =
    useAdminRecords(adminApi.getPayments, "Search orders, payments or email");


  // Refund Dialog
  const [refundTarget, setRefundTarget] = React.useState<AdminPaymentItem | null>(null);
  const [refundReason, setRefundReason] = React.useState("");
  const [partialAmountRupees, setPartialAmountRupees] = React.useState<string>("");
  const [submittingRefund, setSubmittingRefund] = React.useState(false);
  const [checkingRefundId, setCheckingRefundId] = React.useState<string | null>(null);



  const handleProcessRefund = async () => {
    if (!refundTarget || !refundReason.trim()) return;
    try {
      setSubmittingRefund(true);
      const amountPaise = Math.round(Number(partialAmountRupees) * 100);
      if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 ||
          amountPaise > Math.round(refundTarget.amount_rupees * 100) - (refundTarget.refunded_amount || 0)) {
        toast.error("Enter an amount within the remaining balance.");
        return;
      }
      await adminApi.processRefund(refundTarget.id, refundReason.trim(), amountPaise);
      toast.info("Refund submitted. Check its status before retrying.");
      setRefundTarget(null);
      setRefundReason("");
      setPartialAmountRupees("");
      await fetchPayments();
    } catch {
      toast.error("Refund not confirmed. Check Razorpay before retrying.");
    } finally {
      setSubmittingRefund(false);
    }
  };

  const handleCheckRefund = async (payment: AdminPaymentItem) => {
    if (checkingRefundId) return;
    try {
      setCheckingRefundId(payment.id);
      const res = await adminApi.checkRefund(payment.id);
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
      await fetchPayments();
    } catch {
      toast.error("Couldn’t reconcile refund status. Check Razorpay directly.");
    } finally {
      setCheckingRefundId(null);
    }
  };

  const columns: ColumnDef<AdminPaymentItem>[] = [
    {
      accessorKey: "provider_order_id",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Order ID" />,
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex flex-col">
            <span className="font-mono font-medium text-foreground text-xs">{p.provider_order_id || p.order_id}</span>
            <span className="font-mono text-sm text-muted-foreground">{p.provider_payment_id || "Awaiting capture"}</span>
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
          <div className="flex flex-col">
              <Link
              href={`/admin/users/${p.user_id || ""}`}
              className="text-xs font-mono font-medium text-foreground hover:underline hover:text-primary transition-colors"
            >
              {p.user_email || (p.user_id || "").slice(0, 8)}
            </Link>
          </div>
        );
      },
    },
    {
      accessorKey: "amount_rupees",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Amount" />,
      cell: ({ row }) => {
        const amount = row.getValue("amount_rupees") as number;
        return (
          <div className="flex items-center gap-1 font-mono font-bold text-sm text-foreground">
            <span>₹{amount.toLocaleString()}</span>
            {!!row.original.refunded_amount && <span> · ₹{(row.original.refunded_amount / 100).toFixed(2)} refunded</span>}
            {row.original.pending_refund && <span> · Refund pending</span>}
          </div>
        );
      },
    },
    {
      accessorKey: "payment_status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const status = (row.getValue("payment_status") as string).toLowerCase();
        let color = "bg-emerald-500/10 text-success border-emerald-500/20";
        if (status === "failed") {
          color = "bg-rose-500/10 text-destructive border-rose-500/20";
        } else if (status === "refunded") {
          color = "bg-amber-500/10 text-warning border-amber-500/20";
        } else if (status === "created") {
          color = "bg-muted text-muted-foreground border-border";
        }

        return (
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-mono  font-semibold ${color}`}>
            {status}
          </span>
        );
      },
    },
    {
      accessorKey: "coupon_code",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Coupon" />,
      cell: ({ row }) => {
        const coupon = row.getValue("coupon_code") as string | null;
        return coupon ? (
          <Badge variant="outline" className="font-mono text-xs bg-primary/5 text-primary border-primary/20">
            {coupon}
          </Badge>
        ) : (
          <span className="text-muted-foreground text-xs">—</span>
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
        return <span className="font-mono text-sm text-muted-foreground">{dt ? formatAdminDate(dt, "date") : "—"}</span>;
      },
    },
    {
      id: "actions",
      cell: ({ row }) => {
        const p = row.original;
        const normalized = (p.payment_status || "").toUpperCase();
        const isPaid = normalized === "CAPTURED" || normalized === "PAID";
        const isRefunded = normalized === "REFUNDED";

        return (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-7">
                <MoreHorizontal className="size-4" />
                <span className="sr-only">Actions</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel className="text-xs">Payment</DropdownMenuLabel>
              <DropdownMenuItem onClick={() => router.push(`/admin/users/${p.user_id}`)}>
                <UserRound className="mr-2 size-3.5" />
                <span>Customer Profile</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {canRefund && isPaid && !isRefunded && !p.pending_refund && (
                <DropdownMenuItem
                  onClick={() => {
                    setRefundTarget(p);
                    setPartialAmountRupees((p.amount_rupees - (p.refunded_amount || 0) / 100).toFixed(2));
                  }}
                  className="text-warning focus:text-warning"
                >
                  <RotateCcw className="mr-2 size-3.5" />
                  <span>Issue Refund</span>
                </DropdownMenuItem>
              )}
              {canRefund && p.pending_refund && (
                <DropdownMenuItem
                  disabled={checkingRefundId === p.id}
                  onClick={() => void handleCheckRefund(p)}
                >
                  <RefreshCw className={`mr-2 size-3.5 ${checkingRefundId === p.id ? "animate-spin" : ""}`} />
                  <span>{checkingRefundId === p.id ? "Checking..." : "Check refund"}</span>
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
        title="Payments"
        description="Find an order, check its capture status or review a refund."
        breadcrumbs={[{ label: "Overview", href: "/admin" }, { label: "Payments" }]}
        actions={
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
        }
      />

      {notice}
      <DataTable
        columns={columns}
        data={payments}
        searchControl={searchControl}
        isLoading={refreshing && !payments.length}
        exportFilename="fastac_payments_ledger.csv"
      />

      {/* Refund Modal */}
      <Dialog open={refundTarget !== null} onOpenChange={(open) => !open && setRefundTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="size-4 text-warning" />
              <span>Process Payment Refund</span>
            </DialogTitle>
            <DialogDescription>
              Reconcile a refund for Order <span className="font-mono text-foreground">{refundTarget?.provider_order_id || refundTarget?.order_id}</span> via Razorpay.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3 text-xs">
            <div className="space-y-1.5">
              <label className="font-medium text-foreground">
                Refund Amount (₹ INR) <span className="text-destructive">*</span>
              </label>
              <Input
                type="number"
                step="0.01"
                min="0.01"
                max={(refundTarget?.amount_rupees || 0) - (refundTarget?.refunded_amount || 0) / 100}
                value={partialAmountRupees}
                onChange={(e) => setPartialAmountRupees(e.target.value)}
                className="font-mono text-xs"
              />
              <span className="text-sm text-muted-foreground">
                Remaining ₹{((refundTarget?.amount_rupees || 0) - (refundTarget?.refunded_amount || 0) / 100).toFixed(2)}
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="font-medium text-foreground">
                Refund Reason <span className="text-destructive">*</span>
              </label>
              <Input
                placeholder="e.g., Customer dissatisfaction with compilation latency"
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                className="text-xs"
              />
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="outline" size="sm" onClick={() => setRefundTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="default"
              size="sm"
              disabled={submittingRefund || refundReason.trim().length < 3 || !(Number(partialAmountRupees) > 0)}
              onClick={handleProcessRefund}
              className="bg-destructive text-background"
            >
              {submittingRefund ? "Issuing..." : "Confirm Refund"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
