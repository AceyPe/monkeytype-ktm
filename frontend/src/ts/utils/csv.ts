import { format } from "date-fns/format";

export type CsvValue = string | number | boolean | null | undefined;

function escapeCsvValue(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  // values starting with these are run as formulas by spreadsheet apps
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) text = `"${text.replaceAll('"', '""')}"`;
  return text;
}

export function toCsv(header: string[], rows: CsvValue[][]): string {
  return [header, ...rows]
    .map((row) => row.map(escapeCsvValue).join(","))
    .join("\r\n");
}

/** e.g. "users" -> "users-2026-12-12.csv" */
export function csvFileName(base: string): string {
  const safe = base
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${safe === "" ? "export" : safe}-${format(new Date(), "yyyy-MM-dd")}.csv`;
}

export function downloadCsv(
  fileName: string,
  header: string[],
  rows: CsvValue[][],
): void {
  // the BOM makes Excel read the file as UTF-8 (non-latin names)
  const blob = new Blob(["﻿", toCsv(header, rows)], {
    type: "text/csv;charset=utf-8",
  });
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = fileName;
  document.body.appendChild(link); // required for Firefox
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}
