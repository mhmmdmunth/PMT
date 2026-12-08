/**
 * Google Apps Script Two-Way Bridge for Shipyard Repair List & RAB
 *
 * Cara pasang:
 * 1. Buka Google Spreadsheet -> Extensions -> Apps Script
 * 2. Tempel seluruh kode ini ke Code.gs lalu Save
 * 3. Klik Deploy -> New deployment -> Type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Salin URL Web App (https://script.google.com/macros/s/.../exec)
 *    lalu tempel ke menu "Google Sheets" di aplikasi (tidak perlu login pop-up Firebase!)
 */

function jsonOutput(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * Dipanggil aplikasi web untuk membaca (Pull) isi Google Sheet secara langsung
 */
function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var params = (e && e.parameter) || {};
    var sheets = ss.getSheets();
    var availableSheets = sheets.map(function (s) {
      return s.getName();
    });

    var requestedSheet = params.sheetName;
    var sheet =
      (requestedSheet && ss.getSheetByName(requestedSheet)) ||
      ss.getSheetByName('Repair List & RAB') ||
      sheets[0];

    var rows = sheet.getDataRange().getDisplayValues();

    return jsonOutput({
      success: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      documentTitle: ss.getName(),
      sheetTitle: sheet.getName(),
      availableSheets: availableSheets,
      rows: rows,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return jsonOutput({
      success: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Dipanggil aplikasi web untuk mengirim (Push) pembaruan data ke Google Sheet
 */
function doPost(e) {
  try {
    var bodyText = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var data = JSON.parse(bodyText);
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (data.action === 'push' && Array.isArray(data.rows)) {
      var targetName = data.sheetName || 'Repair List & RAB';
      var sheet = ss.getSheetByName(targetName) || ss.insertSheet(targetName);

      // Siapkan banner judul & subtitle di baris 1-2 jika belum ada atau diperbarui
      var rows = data.rows;
      var colCount = rows.length > 0 ? Math.max(17, rows[0].length) : 17;

      var lastRow = sheet.getLastRow();
      var clearCols = Math.max(colCount, sheet.getLastColumn(), 17);
      if (lastRow >= 4) {
        sheet.getRange(4, 1, lastRow - 3, clearCols).clearContent();
      }

      if (data.titleBanner) {
        sheet.getRange(1, 1).setValue(data.titleBanner);
      }
      if (data.subtitleBanner) {
        sheet.getRange(2, 1).setValue(data.subtitleBanner);
      }

      if (rows.length > 0) {
        var normalizedRows = rows.map(function (r) {
          var rowCopy = Array.isArray(r) ? r.slice(0, colCount) : [];
          while (rowCopy.length < colCount) {
            rowCopy.push('');
          }
          return rowCopy;
        });

        sheet.getRange(4, 1, normalizedRows.length, colCount).setValues(normalizedRows);
        sheet.setFrozenRows(4);
        sheet
          .getRange(4, 1, 1, colCount)
          .setBackground('#03442C')
          .setFontColor('#FFFFFF')
          .setFontWeight('bold');

        if (normalizedRows.length > 1) {
          sheet.getRange(5, 13, normalizedRows.length - 1, 1).setNumberFormat('#,##0.00');
          sheet.getRange(5, 14, normalizedRows.length - 1, 2).setNumberFormat('#,##0');
        }
      }

      return jsonOutput({
        success: true,
        spreadsheetId: ss.getId(),
        spreadsheetUrl: ss.getUrl(),
        documentTitle: ss.getName(),
        targetSheetName: sheet.getName(),
        updatedRows: rows.length,
        updatedCells: rows.length * (rows[0] ? rows[0].length : 0),
        timestamp: new Date().toISOString(),
      });
    }

    return jsonOutput({
      success: true,
      spreadsheetId: ss.getId(),
      documentTitle: ss.getName(),
      message: 'Apps Script Web App aktif.',
    });
  } catch (err) {
    return jsonOutput({
      success: false,
      error: err && err.message ? err.message : String(err),
    });
  }
}

/**
 * Opsional: Mengirim notifikasi/data dari Google Sheet ke endpoint Vercel/Server
 */
function syncShipyardDataToApp() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName('Repair List & RAB') || ss.getActiveSheet();
  var rows = sheet.getDataRange().getValues();

  var payload = {
    projectId: 'proj-f049',
    action: 'push',
    spreadsheetId: ss.getId(),
    sheetName: sheet.getName(),
    rows: rows,
  };

  var options = {
    method: 'post',
    contentType: 'application/json',
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  // Pastikan project sudah di-push ke GitHub & ter-deploy di Vercel
  var appUrl = 'https://pmtproject01.vercel.app/api/apps-script/sync';
  var response = UrlFetchApp.fetch(appUrl, options);
  Logger.log('HTTP ' + response.getResponseCode() + ': ' + response.getContentText());
}

function setupShipyardTrigger() {
  ScriptApp.newTrigger('syncShipyardDataToApp')
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onEdit()
    .create();
}
