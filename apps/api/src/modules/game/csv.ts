function csvCell(value: string | number | null) {
  let text = String(value ?? "");
  if (/^[\s\uFEFF]*[=+@\-]|^[\t\r\n]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}
export function encodeCsv(rows: (string | number | null)[][]) {
  return (
    "\uFEFF" +
    rows.map((row) => row.map(csvCell).join(",")).join("\r\n") +
    "\r\n"
  );
}
