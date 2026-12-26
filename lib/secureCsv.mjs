export function encodeSpreadsheetCsv(rows) {
  return rows.map(row => row.map(value => {
    let text = String(value ?? "");
    // Spreadsheet applications can interpret untrusted cells as formulas.
    if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
}
