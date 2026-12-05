import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileDown,
  FileSpreadsheet,
  Printer,
  Search,
} from "lucide-react";
import { Button, Input } from "./ui";
import { downloadCsv } from "../utilities/cn";
import { downloadExcelXml, downloadPdf, openPrintView } from "../utilities/tableExports";

export interface ColumnDef<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  exportValue?: (row: T) => string | number;
  exportHeader?: string;
  sortValue?: (row: T) => string | number | null | undefined;
}

interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  searchPlaceholder?: string;
  searchFilter?: (row: T, query: string) => boolean;
  pageSize?: number;
  emptyMessage?: string;
  exportFilename?: string;
  toolbarExtra?: React.ReactNode;
}

export function DataTable<T>({
  data,
  columns,
  searchPlaceholder = "Search records...",
  searchFilter,
  pageSize = 10,
  emptyMessage = "No matching records found.",
  exportFilename,
  toolbarExtra,
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [sortState, setSortState] = useState<{ key: string; direction: "asc" | "desc" } | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!query.trim()) return data;
    const q = query.trim().toLowerCase();
    if (searchFilter) return data.filter((row) => searchFilter(row, q));
    return data.filter((row) =>
      columns.some(
        (column) =>
          column.exportValue &&
          String(column.exportValue(row)).toLowerCase().includes(q)
      )
    );
  }, [columns, data, query, searchFilter]);

  const sorted = useMemo(() => {
    if (!sortState) return filtered;
    const col = columns.find((c) => c.key === sortState.key);
    const getVal = col?.sortValue ?? col?.exportValue;
    if (!getVal) return filtered;

    return [...filtered].sort((a, b) => {
      const av = getVal(a) ?? "";
      const bv = getVal(b) ?? "";
      if (typeof av === "number" && typeof bv === "number") {
        return sortState.direction === "asc" ? av - bv : bv - av;
      }
      const cmp = String(av).localeCompare(String(bv), undefined, { numeric: true, sensitivity: "base" });
      return sortState.direction === "asc" ? cmp : -cmp;
    });
  }, [columns, filtered, sortState]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const exportColumns = columns.filter(
    (column): column is ColumnDef<T> & { exportValue: (row: T) => string | number } =>
      typeof column.exportValue === "function"
  );
  const exportHeaders = exportColumns.map((column) => column.exportHeader ?? column.header);
  const exportRows = sorted.map((row) => exportColumns.map((column) => column.exportValue(row)));
  const exportTitle = exportFilename?.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") ?? "Report";

  const toggleSort = (key: string) => {
    setPage(1);
    setSortState((prev) => {
      if (!prev || prev.key !== key) return { key, direction: "asc" };
      if (prev.direction === "asc") return { key, direction: "desc" };
      return null;
    });
  };

  const handleExportCsv = () => {
    if (!exportFilename) return;
    downloadCsv(exportFilename, exportHeaders, exportRows);
  };

  const handleExportExcel = () => {
    if (!exportFilename) return;
    downloadExcelXml(exportFilename.replace(/\.[^.]+$/, ".xls"), exportTitle, exportHeaders, exportRows);
  };

  const handleExportPdf = () => {
    if (!exportFilename) return;
    downloadPdf(exportFilename.replace(/\.[^.]+$/, ".pdf"), exportTitle, exportHeaders, exportRows);
  };

  const handlePrint = () => {
    setPrintNotice(null);
    if (!openPrintView(exportTitle, exportHeaders, exportRows)) {
      setPrintNotice("The print window was blocked by your browser. Allow pop-ups to print this report.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            aria-label={searchPlaceholder}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className="pl-8"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbarExtra}
          {exportFilename && exportColumns.length > 0 && (
            <>
              <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
                <Download className="h-3.5 w-3.5" /> CSV
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleExportExcel}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handleExportPdf}>
                <FileDown className="h-3.5 w-3.5" /> PDF
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="h-3.5 w-3.5" /> Print
              </Button>
            </>
          )}
        </div>
      </div>

      {printNotice && (
        <p role="alert" className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {printNotice}
        </p>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600 dark:bg-slate-900/70 dark:text-slate-300">
            <tr>
              {columns.map((col) => {
                const isSortable = Boolean(col.sortValue ?? col.exportValue);
                const activeSort = sortState?.key === col.key ? sortState.direction : null;
                return (
                  <th key={col.key} className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                    {isSortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className="inline-flex items-center gap-1 font-semibold uppercase hover:text-slate-900 dark:hover:text-white"
                      >
                        <span>{col.header}</span>
                        {activeSort === "asc" ? (
                          <ArrowUp className="h-3 w-3" />
                        ) : activeSort === "desc" ? (
                          <ArrowDown className="h-3 w-3" />
                        ) : (
                          <ArrowUpDown className="h-3 w-3 opacity-40" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800 dark:bg-slate-900">
            {paginated.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-sm text-slate-500">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginated.map((row, idx) => (
                <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  {columns.map((col) => (
                    <td key={col.key} className="px-4 py-3 text-slate-700 dark:text-slate-200">
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
        <span>
          Showing {sorted.length === 0 ? 0 : (safePage - 1) * pageSize + 1} to{" "}
          {Math.min(safePage * pageSize, sorted.length)} of {sorted.length} records
        </span>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Previous page"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="px-2 font-medium">
            Page {safePage} / {totalPages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label="Next page"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );
}
