// js/services/export.js — JSON Backup & Excel-friendly UTF-8 BOM CSV exports
export function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 500);
}

export function exportJSON(payload, prefix = 'worktrack-backup') {
  const date = new Date().toISOString().slice(0, 10);
  downloadFile(`${prefix}-${date}.json`, JSON.stringify(payload, null, 2), 'application/json');
}

function csvCell(val) {
  const s = String(val ?? '');
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function exportCSV(filename, headers, rows) {
  // UTF-8 BOM ensures Arabic text opens properly in Microsoft Excel
  const lines = [
    headers.map(csvCell).join(','),
    ...rows.map((r) => r.map(csvCell).join(','))
  ];
  downloadFile(filename, '\uFEFF' + lines.join('\r\n'), 'text/csv;charset=utf-8');
}
