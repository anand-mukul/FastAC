"use client";
import { formatAdminDate } from "@/lib/admin-time";
import { useAuth } from "@/lib/auth-context";

import * as React from "react";
import Link from "next/link";
import { ColumnDef } from "@tanstack/react-table";
import {
  LifeBuoy,
  RefreshCw,
  Eye,
} from "lucide-react";
import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { DataTable } from "@/components/data-table/data-table";
import { DataTableColumnHeader } from "@/components/data-table/data-table-column-header";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supportApi, SupportTicketDetailItem } from "@/lib/api";
import { toast } from "sonner";

export default function AdminSupportPage() {
  const { isAdmin } = useAuth();
  const [tickets, setTickets] = React.useState<SupportTicketDetailItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  // View & Status Modal
  const [activeTicket, setActiveTicket] = React.useState<SupportTicketDetailItem | null>(null);
  const [loadingThread, setLoadingThread] = React.useState(false);
  const [updatingStatus, setUpdatingStatus] = React.useState(false);
  const [replyText, setReplyText] = React.useState("");
  const [isInternalNote, setIsInternalNote] = React.useState(false);
  const [sendingReply, setSendingReply] = React.useState(false);

  const fetchTickets = React.useCallback(async () => {
    try {
      setRefreshing(true);
      const data = await supportApi.getAdminTickets();
      setTickets(data);
    } catch (err) {
      console.error("Failed to load support tickets:", err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void Promise.resolve().then(() => fetchTickets());
  }, [fetchTickets]);

  const handleViewTicket = async (ticket: SupportTicketDetailItem) => {
    setActiveTicket(ticket);
    setReplyText("");
    setIsInternalNote(!isAdmin);
    if (!isAdmin) return;
    try {
      setLoadingThread(true);
      const full = await supportApi.getTicket(ticket.id);
      setActiveTicket(current => current?.id === full.id ? full : current);
    } catch (err) {
      console.error("Failed to fetch full ticket thread:", err);
      toast.error("Failed to load full message thread");
    } finally {
      setLoadingThread(false);
    }
  };

  const handleSendAdminMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || replyText.trim().length < 2) return;
    try {
      setSendingReply(true);
      if (!isAdmin || isInternalNote) {
        await supportApi.postInternalNote(activeTicket.id, replyText.trim());
        toast.success("Internal staff note saved.");
      } else {
        await supportApi.replyTicket(activeTicket.id, replyText.trim());
        toast.success("Public reply sent to customer.");
      }
      setReplyText("");
      if (isAdmin) {
        const updated = await supportApi.getTicket(activeTicket.id);
        setActiveTicket(current => current?.id === updated.id ? updated : current);
      }
      await fetchTickets();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to post message";
      toast.error(msg);
    } finally {
      setSendingReply(false);
    }
  };

  const handleUpdateStatus = async (ticketId: string, status: string) => {
    const normalized = status.toUpperCase();
    try {
      setUpdatingStatus(true);
      await supportApi.updateTicketStatus(ticketId, normalized);
      toast.success(`Ticket marked as ${normalized}`);
      if (activeTicket && activeTicket.id === ticketId) {
        setActiveTicket({ ...activeTicket, status: normalized });
      }
      await fetchTickets();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Failed to update ticket status";
      toast.error(msg);
    } finally {
      setUpdatingStatus(false);
    }
  };

  const columns: ColumnDef<SupportTicketDetailItem>[] = [
    {
      accessorKey: "subject",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Ticket" />,
      cell: ({ row }) => {
        const t = row.original;
        return (
          <div className="flex flex-col">
            <span className="font-semibold text-sm text-foreground">{t.subject}</span>
            <span className="font-mono text-sm text-muted-foreground">ID: {t.id.slice(0, 8)}...</span>
          </div>
        );
      },
    },
    {
      accessorKey: "user_id",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Customer" />,
      cell: ({ row }) => {
        const t = row.original;
        return (
          <Link
            href={`/admin/users/${t.user_id}`}
            className="text-xs text-muted-foreground hover:underline hover:text-primary transition-colors"
          >
            {t.user_id.slice(0, 8)}...
          </Link>
        );
      },
    },
    {
      accessorKey: "category",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Category" />,
      cell: ({ row }) => (
        <Badge variant="outline" className="font-mono text-xs">
          {row.getValue("category")}
        </Badge>
      ),
    },
    {
      accessorKey: "priority",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Priority" />,
      cell: ({ row }) => {
        const priority = (row.getValue("priority") as string).toLowerCase();
        let color = "text-muted-foreground";
        if (priority === "urgent" || priority === "high") color = "text-destructive font-bold";
        else if (priority === "medium") color = "text-warning font-semibold";

        return <span className={`font-mono text-xs  ${color}`}>{priority}</span>;
      },
    },
    {
      accessorKey: "status",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
      cell: ({ row }) => {
        const status = (row.getValue("status") as string).toLowerCase();
        let color = "bg-primary/10 text-primary border-primary/20";
        if (status === "resolved") color = "bg-emerald-500/10 text-success border-emerald-500/20";
        else if (status === "closed") color = "bg-muted text-muted-foreground border-border";

        return (
          <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-mono  font-semibold ${color}`}>
            {status}
          </span>
        );
      },
    },
    {
      accessorKey: "created_at",
      header: ({ column }) => <DataTableColumnHeader column={column} title="Submitted" />,
      cell: ({ row }) => {
        const dt = row.getValue("created_at") as string;
        return <span className="font-mono text-sm text-muted-foreground">{dt ? formatAdminDate(dt, "date") : "—"}</span>;
      },
    },
    {
      id: "actions",
      cell: ({ row }) => {
        const t = row.original;
        return (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => handleViewTicket(t)}
            className="h-7 gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <Eye className="size-3.5" />
            <span>View</span>
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Support tickets"
        description={isAdmin ? "Manage tickets, reply to customers and add private notes." : "Review ticket status and add internal notes."}
        breadcrumbs={isAdmin ? [{ label: "Overview", href: "/admin" }, { label: "Support" }] : [{ label: "Support" }]}
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={fetchTickets}
            disabled={refreshing}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw className={`size-3.5 ${refreshing ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </Button>
        }
      />

      <DataTable
        columns={columns}
        data={tickets}
        searchKey="subject"
        searchPlaceholder="Filter support tickets by subject..."
        isLoading={loading}
        exportFilename="fastac_support_tickets.csv"
      />

      {/* Ticket Details & Resolution Modal */}
      <Dialog open={activeTicket !== null} onOpenChange={(open) => !open && setActiveTicket(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <LifeBuoy className="size-4 text-primary" />
              <span>Ticket: {activeTicket?.subject}</span>
            </DialogTitle>
            <DialogDescription>
              Customer ID: <span className="font-mono text-foreground">{activeTicket?.user_id}</span> • Created:{" "}
              {activeTicket?.created_at ? formatAdminDate(activeTicket.created_at, "full") : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3 text-xs">
            <div className="max-h-56 overflow-y-auto space-y-2 rounded-lg bg-muted/30 p-3 border border-border">
              {!isAdmin ? (
                <p className="text-muted-foreground">You can change the status and add private notes. Only administrators can view the conversation and send customer replies.</p>
              ) : loadingThread ? (
                <p className="text-muted-foreground text-center py-4 animate-pulse">Loading ticket conversation...</p>
              ) : activeTicket?.messages && activeTicket.messages.length > 0 ? (
                activeTicket.messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-2.5 rounded border space-y-1 ${
                      m.is_internal_note
                        ? "bg-amber-500/10 border-amber-500/30"
                        : "bg-background border-border/60"
                    }`}
                  >
                    <div className="flex justify-between items-center text-sm text-muted-foreground font-mono">
                      <span className="font-semibold text-foreground flex items-center gap-1.5">
                        {m.sender_role}
                        {m.is_internal_note && (
                          <Badge variant="outline" className="text-xs px-1 py-0 border-amber-500/40 text-warning">
                            Internal note
                          </Badge>
                        )}
                      </span>
                      <span>{formatAdminDate(m.created_at, "full")}</span>
                    </div>
                    <p className="text-foreground whitespace-pre-wrap">{m.message_text}</p>
                  </div>
                ))
              ) : (
                <p className="text-muted-foreground text-center py-4">No message thread available.</p>
              )}
            </div>

            <form onSubmit={handleSendAdminMessage} className="space-y-2 pt-1 border-t border-border">
              <div className="flex items-center justify-between">
                <label htmlFor="ticket-message" className="font-semibold text-foreground">
                  {isInternalNote ? "Staff Internal Note (Hidden from customer)" : "Public Support Reply"}
                </label>
                {isAdmin && <label className="inline-flex items-center gap-1.5 text-sm text-muted-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isInternalNote}
                    onChange={(e) => setIsInternalNote(e.target.checked)}
                    className="rounded border-border"
                  />
                  <span>Internal Note</span>
                </label>}
              </div>
              <textarea id="ticket-message" maxLength={5000}
                rows={3}
                placeholder={isInternalNote ? "Add private investigation note..." : "Write a reply visible to the customer..."}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                required
                minLength={2}
                className="w-full rounded-lg border border-border bg-background p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-hidden"
              />
              <div className="flex justify-end">
                <Button type="submit" size="sm" disabled={sendingReply || replyText.trim().length < 2} className="h-7 text-xs">
                  {sendingReply ? "Sending..." : isInternalNote ? "Save Internal Note" : "Send Reply"}
                </Button>
              </div>
            </form>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-muted-foreground block text-xs">Category</span>
                <span className="font-mono font-semibold text-foreground">{activeTicket?.category}</span>
              </div>
              <div>
                <span className="text-muted-foreground block text-xs">Priority</span>
                <span className="font-mono font-semibold text-destructive">{activeTicket?.priority}</span>
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-border">
              <span className="font-semibold text-foreground block">Update Ticket Status</span>
              <div className="flex items-center gap-2 flex-wrap">
                <Button
                  size="sm"
                  variant={activeTicket?.status?.toUpperCase() === "IN_PROGRESS" ? "default" : "outline"}
                  onClick={() => activeTicket && handleUpdateStatus(activeTicket.id, "IN_PROGRESS")}
                  disabled={updatingStatus}
                  className="text-xs h-7"
                >
                  In Progress
                </Button>
                <Button
                  size="sm"
                  variant={activeTicket?.status?.toUpperCase() === "RESOLVED" ? "default" : "outline"}
                  onClick={() => activeTicket && handleUpdateStatus(activeTicket.id, "RESOLVED")}
                  disabled={updatingStatus}
                  className="text-xs h-7 text-success hover:text-success"
                >
                  Resolve
                </Button>
                <Button
                  size="sm"
                  variant={activeTicket?.status?.toUpperCase() === "CLOSED" ? "default" : "outline"}
                  onClick={() => activeTicket && handleUpdateStatus(activeTicket.id, "CLOSED")}
                  disabled={updatingStatus}
                  className="text-xs h-7 text-muted-foreground"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setActiveTicket(null)}>
              Dismiss
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

