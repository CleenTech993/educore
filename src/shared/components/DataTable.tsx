import React, { useMemo, useState } from "react";
import { Search, ChevronLeft, ChevronRight, Download, FileDown, FileSpreadsheet, Printer } from "lucide-react";
import { Button, Input } from "./ui";
import { downloadCsv } from "../utilities/cn";
import { downloadExcelXml, downloadPdf, openPrintView } from "../utilities/tableExports";

export interface ColumnDef<T> {
  key: string;
  header: string;
  render: (row: T) => React.ReactNode;
  exportValue?: (row: T) => string | number;
  exportHeader?: string;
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

  const filtered = useMemo(() => {
    if (!query.trim()) return data;
    const q = query.trim().toLowerCase();
    if (searchFilter) return data.filter((row) => searchFilter(row, q));
    return data.filter((row) =>
      columns.some((column) =>
        column.exportValue &&
        String(column.exportValue(row)).toLowerCase().includes(q)
      )
    );
  }, [columns, data, query, searchFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginated = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const exportColumns = columns.filter(
      (column): column is ColumnDef<T> & { exportValue: (row: T) => string | number } =>
        typeof column.exportValue === "function"
  );
  const exportHeaders = exportColumns.map((column) => column.exportHeader ?? column.header);
  const exportRows = filtered.map((row) => exportColumns.map((column) => column.exportValue(row)));
  const exportTitle = exportFilename?.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ") ?? "Report";

  const handleExportCsv = () => {
    if (!exportFilename) return;
    const headers = exportHeaders;
    const rows = exportRows;
    downloadCsv(exportFilename, headers, rows);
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
    if (!openPrintView(exportTitle, exportHeaders, exportRows)) {
      window.alert("The print window was blocked. Allow pop-ups to print this report.");
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-slate-400" />
          <Input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder={searchPlaceholder}
            className="pl-8"
          />
        </div>
        <div className="flex items-center gap-2">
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

      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600 dark:bg-slate-900/70 dark:text-slate-300">
            <tr>
              {columns.map((col) => (
                <th key={col.key} className="border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                  {col.header}
                </th>
              ))}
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

      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>
          Showing {filtered.length === 0 ? 0 : (safePage - 1) * pageSize + 1} to{" "}
          {Math.min(safePage * pageSize, filtered.length)} of {filtered.length} records
        </span>
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            size="sm"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </Button>
          <span className="px-2 font-medium">
            Page {safePage} / {totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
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
