import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export type ExportCell = string | number;

function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function escapeXml(value: string): string {
  return value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cellValue(value: ExportCell): string {
  return String(value);
}

export function downloadExcelXml(
  filename: string,
  title: string,
  headers: string[],
  rows: ExportCell[][]
): void {
  const column = (value: ExportCell) => {
    const type = typeof value === "number" && Number.isFinite(value) ? "Number" : "String";
    return `<Cell><Data ss:Type="${type}">${escapeXml(cellValue(value))}</Data></Cell>`;
  };
  const worksheetName = escapeXml(title.replace(/[\\/?*:[\]]/g, " ").slice(0, 31) || "Report");
  const sheetRows = [
    `<Row>${headers.map((value) => column(value)).join("")}</Row>`,
    ...rows.map((row) => `<Row>${row.map((value) => column(value)).join("")}</Row>`),
  ].join("");
  const xml = `<?xml version="1.0"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
  xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
  <Worksheet ss:Name="${worksheetName}"><Table>${sheetRows}</Table></Worksheet>
</Workbook>`;
  downloadBlob(filename, new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" }));
}

export function downloadPdf(
  filename: string,
  title: string,
  headers: string[],
  rows: ExportCell[][]
): void {
  const doc = new jsPDF({ orientation: headers.length > 6 ? "landscape" : "portrait" });
  doc.setFontSize(14);
  doc.text(title, 14, 16);
  autoTable(doc, {
    head: [headers],
    body: rows.map((row) => row.map(cellValue)),
    startY: 23,
    styles: { fontSize: 8, cellPadding: 2, overflow: "linebreak" },
    headStyles: { fillColor: [30, 58, 138] },
    didDrawPage: () => {
      const pageCount = doc.getNumberOfPages();
      doc.setFontSize(8);
      doc.text(`Page ${pageCount}`, doc.internal.pageSize.getWidth() - 14, doc.internal.pageSize.getHeight() - 7, {
        align: "right",
      });
    },
  });
  doc.save(filename);
}

export function openPrintView(
  title: string,
  headers: string[],
  rows: ExportCell[][]
): boolean {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return false;
  const head = headers.map((value) => `<th>${escapeHtml(value)}</th>`).join("");
  const body = rows.map((row) =>
    `<tr>${row.map((value) => `<td>${escapeHtml(cellValue(value))}</td>`).join("")}</tr>`
  ).join("");
  printWindow.document.open();
  printWindow.document.write(`<!doctype html>
    <html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
    <style>
      body{font:12px Arial,sans-serif;color:#111827;margin:24px}
      h1{font-size:18px;margin:0 0 16px}
      table{border-collapse:collapse;width:100%}
      th,td{border:1px solid #cbd5e1;padding:6px;text-align:left;vertical-align:top}
      th{background:#e2e8f0}
      @media print{body{margin:12mm}thead{display:table-header-group}}
    </style></head><body><h1>${escapeHtml(title)}</h1>
    <table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    <script>window.onload=function(){window.print()}</script></body></html>`);
  printWindow.document.close();
  return true;
}
