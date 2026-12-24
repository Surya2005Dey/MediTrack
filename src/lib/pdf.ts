/*
 * Table-style PDF reports. jsPDF's built-in fonts only cover Latin-1, so the rupee
 * sign is written as "Rs." and other unsupported characters become "?".
 */
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

export function pdfText(value: string): string {
  return value.replaceAll("₹", "Rs. ").replace(/[^\n\x20-\x7E\xA0-\xFF]/g, "?");
}

export function pdfMoney(minor: number, currency: string): string {
  const amount = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(minor / 100);
  return `${currency === "INR" ? "Rs." : currency} ${amount}`;
}

export function buildPdf(input: {
  title: string;
  subtitle: string[];
  summary: [string, string][];
  headers: string[];
  rows: string[][];
  /** column indexes holding numbers, aligned right */
  numeric: number[];
}): ArrayBuffer {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const left = 36;
  let y = 44;

  doc.setFont("helvetica", "bold").setFontSize(16);
  doc.text(pdfText(input.title), left, y);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(100);
  for (const line of input.subtitle) {
    y += 14;
    doc.text(pdfText(line), left, y);
  }
  doc.setTextColor(20);
  if (input.summary.length) {
    y += 18;
    doc.setFont("helvetica", "bold").setFontSize(10);
    const summary = input.summary.map(([label, value]) => `${label}: ${value}`).join("     ");
    const wrapped: string[] = doc.splitTextToSize(
      pdfText(summary),
      doc.internal.pageSize.getWidth() - left * 2,
    );
    doc.text(wrapped, left, y);
    y += (wrapped.length - 1) * 12;
  }

  const numeric = new Set(input.numeric);
  autoTable(doc, {
    startY: y + 14,
    margin: { left, right: left, bottom: 36 },
    head: [input.headers.map(pdfText)],
    body: input.rows.length
      ? input.rows.map((row) => row.map(pdfText))
      : [[{ content: "No records for this report.", colSpan: input.headers.length }]],
    styles: { font: "helvetica", fontSize: 8, cellPadding: 4, overflow: "linebreak" },
    headStyles: { fillColor: [15, 118, 110], textColor: 255 },
    alternateRowStyles: { fillColor: [246, 248, 248] },
    didParseCell: (data) => {
      if (input.rows.length && numeric.has(data.column.index)) data.cell.styles.halign = "right";
    },
  });

  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page++) {
    doc.setPage(page);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(130);
    doc.text(
      `Page ${page} of ${pages}`,
      doc.internal.pageSize.getWidth() - left,
      doc.internal.pageSize.getHeight() - 18,
      { align: "right" },
    );
  }
  return doc.output("arraybuffer");
}
