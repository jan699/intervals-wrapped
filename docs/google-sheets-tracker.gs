/**
 * Google Apps Script pro ukládání zobrazení Intervals Wrapped do Google Tabulky.
 *
 * Jak nasadit:
 * 1. Otevři novou Google Tabulku (sheets.new).
 * 2. V menu klikni na Rozšíření → Apps Script.
 * 3. Smaž výchozí kód a vlož celý tento soubor, pak ulož (Ctrl+S).
 * 4. Klikni vpravo nahoře na Nasadit → Nové nasazení (Deploy → New deployment).
 * 5. Vyber typ: Webová aplikace (Web app).
 *    - Spustit jako (Execute as): Já (Me)
 *    - Kdo má přístup (Who has access): Kdokoli (Anyone)
 * 6. Klikni na Nasadit, povol oprávnění a zkopíruj výslednou URL (končí na /exec).
 * 7. URL vlož do src/api/tracker.js do konstanty GOOGLE_SHEETS_WEBHOOK_URL.
 */

function sanitizeCell(val) {
  var str = String(val == null ? '' : val).replace(/[\r\n]+/g, ' ').trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

    // Při prvním zápisu automaticky vytvoří hlavičku tabulky
    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        'Datum a čas',
        'Jméno',
        'Zdroj',
        'Období',
        'Archetyp',
        'Hodiny',
        'Aktivity',
      ]);
      sheet.getRange(1, 1, 1, 7).setFontWeight('bold');
    }

    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var data = JSON.parse(raw);

    var now = Utilities.formatDate(new Date(), 'Europe/Prague', 'dd.MM.yyyy HH:mm:ss');

    sheet.appendRow([
      now,
      sanitizeCell(data.athleteName || 'Neznámý'),
      sanitizeCell(data.source || ''),
      sanitizeCell(data.period || ''),
      sanitizeCell(data.archetype || ''),
      Number(data.hours) || 0,
      Number(data.activities) || 0,
    ]);

    return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(
      ContentService.MimeType.JSON
    );
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
