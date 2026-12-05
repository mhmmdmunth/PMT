/**
 * Google Apps Script / Google Sheets Integration Snippet
 * 
 * Salin kode Apps Script di bawah ini ke editor Google Spreadsheet Anda
 * (Extensions -> Apps Script) agar spreadsheet dapat terhubung dua arah
 * dengan aplikasi Shipyard Management Anda.
 */

function syncShipyardDataToApp() {
  var spreadsheetId = SpreadsheetApp.getActiveSpreadsheet().getId();
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("Repair List & RAB") || SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var rows = sheet.getDataRange().getValues();

  var payload = {
    secretKey: "shipyard_open_source_secret",
    projectId: "proj-f049",
    action: "push",
    spreadsheetId: spreadsheetId,
    sheetName: sheet.getName(),
    rows: rows
  };

  var options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  // Ganti URL di bawah ini dengan URL publik Cloud Run / Vercel aplikasi Anda
  var appUrl = "https://pmtproject01.vercel.app/api/apps-script/sync";
  var response = UrlFetchApp.fetch(appUrl, options);
  Logger.log(response.getContentText());
}

function setupShipyardTrigger() {
  // Jalankan fungsi ini sekali untuk membuat trigger otomatis setiap kali edit spreadsheet
  ScriptApp.newTrigger("syncShipyardDataToApp")
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onEdit(function(e) {
      syncShipyardDataToApp();
    })
    .create();
}
