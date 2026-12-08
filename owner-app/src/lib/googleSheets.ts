import { supabase } from '@/lib/supabase';

export type GoogleSheetName = 'Inventory' | 'Orders' | 'Customer Ledger' | 'Suppliers' | 'Daily Summary' | 'Staff';

export function queueGoogleSheetSync(
  storeId: string,
  sheet: GoogleSheetName,
  headers: string[],
  values: Array<string | number | boolean | null>,
  rowKey: string
) {
  void supabase.functions.invoke('sync-google-sheet-row', {
    body: { storeId, sheet, headers, values, rowKey },
  }).then(({ data, error }) => {
    if (error || !data?.ok) {
      console.warn('Google Sheets sync was not completed.', error ?? data?.error);
    }
  }).catch((error: unknown) => {
    console.warn('Google Sheets sync was not completed.', error);
  });
}

export function googleAppsScriptSource(syncToken: string) {
  return `const TOKEN = '${syncToken}';
function doPost(e) {
  const p = JSON.parse(e.postData.contents);
  if (p.token !== TOKEN) return reply({ok:false});
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) return reply({ok:false});
  const sh = ss.getSheetByName(p.sheet) || ss.insertSheet(p.sheet);
  if (sh.getLastRow() === 0) sh.appendRow(p.headers);
  const rows = sh.getDataRange().getDisplayValues();
  const row = p.values.map(v => typeof v === 'string' && /^[=+\\-@]/.test(v) ? "'" + v : v);
  const index = rows.findIndex((r, i) => i > 0 && String(r[0]) === String(p.rowKey));
  if (index > 0) sh.getRange(index + 1, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return reply({ok:true});
}
function reply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}`;
}
