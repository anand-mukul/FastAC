"use client";
import { csvCell } from "@/lib/reporting";

import * as React from "react";
import {
  ColumnDef,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  flexRender,
  getCoreRowModel,
  getFacetedRowModel,
  getFacetedUniqueValues,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Search, Download, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "cn";
import { DataTablePagination } from "./data-table-pagination";
import { DataTableViewOptions } from "./data-table-view-options";
import { DataTableSkeleton } from "./data-table-skeleton";
import { DataTableEmptyState } from "./data-table-empty-state";

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  searchKey?: string;
  searchControl?: React.ReactNode;
  searchPlaceholder?: string;
  isLoading?: boolean;
  filterComponent?: React.ReactNode;
  exportFilename?: string;
  onRowClick?: (row: TData) => void;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  searchKey,
  searchControl,
  searchPlaceholder = "Search records...",
  isLoading = false,
  filterComponent,
  exportFilename,
  onRowClick,
}: DataTableProps<TData, TValue>) {
  "use no memo";
  const [rowSelection, setRowSelection] = React.useState({});
  const [columnVisibility, setColumnVisibility] =
    React.useState<VisibilityState>({});
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    [],
  );
  const [sorting, setSorting] = React.useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = React.useState("");

  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    state: {
      sorting,
      columnVisibility,
      rowSelection,
      columnFilters,
      globalFilter: searchKey ? undefined : globalFilter,
    },
    enableRowSelection: true,
    onRowSelectionChange: setRowSelection,
    onSortingChange: setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFacetedRowModel: getFacetedRowModel(),
    getFacetedUniqueValues: getFacetedUniqueValues(),
  });

  const exportToCSV = () => {
    if (!data || data.length === 0) return;
    const visible = table
      .getVisibleLeafColumns()
      .filter(
        (col) => col.accessorFn && col.id !== "actions" && col.id !== "select",
      );
    const rows = table.getSortedRowModel().rows;
    const lines = [visible.map((col) => csvCell(col.id)).join(",")];
    for (const row of rows) {
      lines.push(visible.map((col) => csvCell(row.getValue(col.id))).join(","));
    }
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", lines.join("\r\n")], {
        type: "text/csv;charset=utf-8",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      (exportFilename || "fastac-export").replace(/\.csv$/i, "") +
      "-" +
      new Date().toISOString().slice(0, 10) +
      ".csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  if (isLoading && !searchControl) {
    return <DataTableSkeleton columnCount={columns.length} />;
  }

  const isFiltered =
    table.getState().columnFilters.length > 0 || !!globalFilter;

  return (
    <div className="space-y-3">
      {/* Table Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          {searchControl ?? (searchKey ? (
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={
                  (table.getColumn(searchKey)?.getFilterValue() as string) ?? ""
                }
                onChange={(event) =>
                  table.getColumn(searchKey)?.setFilterValue(event.target.value)
                }
                className="h-8 pl-8 text-xs bg-background"
              />
            </div>
          ) : (
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 size-3.5 text-muted-foreground" />
              <Input
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={globalFilter ?? ""}
                onChange={(event) => setGlobalFilter(event.target.value)}
                className="h-8 pl-8 text-xs bg-background"
              />
            </div>
          ))}

          {filterComponent}

          {isFiltered && (
            <Button
              variant="ghost"
              onClick={() => {
                table.resetColumnFilters();
                setGlobalFilter("");
              }}
              className="h-8 px-2 lg:px-3 text-xs"
            >
              Reset
              <X className="ml-1.5 size-3.5" />
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto empty:hidden">
          {exportFilename && table.getFilteredRowModel().rows.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={exportToCSV}
              disabled={!table.getFilteredRowModel().rows.length}
              aria-label="Export all filtered rows as CSV"
              className="h-8 text-xs gap-1.5"
            >
              <Download className="size-3.5" />
              <span className="hidden sm:inline">
                Export {table.getFilteredRowModel().rows.length} rows
              </span>
            </Button>
          )}
          {table.getFilteredRowModel().rows.length > 0 && (
            <DataTableViewOptions table={table} />
          )}
        </div>
      </div>

      {/* Table Surface */}
      <div className="rounded-xl border border-border bg-card overflow-hidden shadow-xs">
        {isLoading ? <DataTableSkeleton columnCount={columns.length} /> : table.getRowModel().rows.length ? (
          <>
            <Table>
              <TableHeader className="bg-muted/40">
                {table.getHeaderGroups().map((headerGroup) => (
                  <TableRow key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      return (
                        <TableHead
                          aria-sort={
                            header.column.getIsSorted() === "asc"
                              ? "ascending"
                              : header.column.getIsSorted() === "desc"
                                ? "descending"
                                : undefined
                          }
                          key={header.id}
                          colSpan={header.colSpan}
                          className="text-xs h-9"
                        >
                          {header.isPlaceholder
                            ? null
                            : flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                        </TableHead>
                      );
                    })}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow
                    key={row.id}
                    data-state={row.getIsSelected() && "selected"}
                    className={cn(
                      "text-sm tabular-nums transition-colors hover:bg-muted/40",
                      onRowClick && "cursor-pointer",
                    )}
                    onClick={() => onRowClick && onRowClick(row.original)}
                  >
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id} className="py-2.5">
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <DataTablePagination table={table} />
          </>
        ) : (
          <DataTableEmptyState
            title={isFiltered ? "No matching records" : "No records yet"}
            description={
              isFiltered
                ? "Change your search or clear the filters."
                : "Records will appear here when available."
            }
          />
        )}
      </div>
    </div>
  );
}
