// Saves data as a file on the owner's computer (web only), for the trip export (Phase 6, FR-12).

/** Downloads `data` as pretty-printed JSON. False where the browser cannot save files. */
export function downloadJson(fileName: string, data: unknown): boolean {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return false;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
