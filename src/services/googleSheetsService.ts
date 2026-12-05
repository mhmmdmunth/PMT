import { WorkCategory, WorkItem, VesselSpec, ProjectSchedule } from '../types';
import { getGoogleAccessToken, clearGoogleAccessToken } from './googleAuthService';
import { countWorkItems, getMeasurableLeafItems } from '../utils/workItemCounting';

export interface LinkedSpreadsheet {
  spreadsheetId: string;
  spreadsheetUrl: string;
  appsScriptUrl?: string;
  title: string;
  sheetName: string;
  availableSheets?: string[];
  lastSyncedAt?: string;
  totalRows?: number;
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
  rowCount?: number;
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  spreadsheetUrl: string;
  documentTitle: string;
  sheets: SheetTabInfo[];
}

export interface DriveSpreadsheetItem {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
}

const STORAGE_KEY_PREFIX = 'shipyard_linked_sheet_';

export function getSafeGoogleSheetUrl(spreadsheetId: string, candidateUrl?: string): string {
  const cleanId = (spreadsheetId || '').replace(/[^a-zA-Z0-9-_]/g, '');
  if (candidateUrl) {
    try {
      const parsed = new URL(candidateUrl);
      if (parsed.protocol === 'https:' && parsed.hostname === 'docs.google.com') {
        return parsed.toString();
      }
    } catch {
      // Fallback to canonical URL below
    }
  }
  return `https://docs.google.com/spreadsheets/d/${cleanId}/edit`;
}

export function getSafeAppsScriptUrl(candidateUrl: string): string | null {
  if (!candidateUrl) return null;
  try {
    const parsed = new URL(candidateUrl.trim());
    if (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'script.google.com' &&
      /^\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(parsed.pathname)
    ) {
      return `${parsed.origin}${parsed.pathname}`;
    }
  } catch {
    // invalid URL
  }
  return null;
}

function buildWeightFormula(it: WorkItem, rowNumber: number): string {
  const r = rowNumber;
  const matType = (it.type || '').toUpperCase();
  if (matType.startsWith('PL') || matType.includes('PLATE') || matType.includes('PELAT')) {
    return `=IF(AND(F${r}>0,G${r}>0,H${r}>0,K${r}>0),F${r}*G${r}*H${r}*0.00000785*K${r},${it.weightKg || 0})`;
  }
  if (matType.startsWith('PP') || matType.includes('PIPE') || matType.includes('PIPA')) {
    return `=IF(AND(G${r}>0,H${r}>0),(G${r}-H${r})*H${r}*0.0246615*(IF(I${r}>0,I${r}/1000,IF(F${r}>100,F${r}/1000,6)))*IF(J${r}>0,J${r},K${r}),${it.weightKg || 0})`;
  }
  if (matType.startsWith('RB') || matType.includes('ROUND') || matType.includes('AS ')) {
    return `=IF(F${r}>0,0.006165*F${r}*F${r}*(IF(I${r}>0,I${r}/1000,6))*IF(J${r}>0,J${r},K${r}),${it.weightKg || 0})`;
  }
  if (matType.startsWith('EA') || matType.startsWith('L') || matType.includes('ANGLE') || matType.includes('SIKU')) {
    return `=IF(AND(F${r}>0,H${r}>0),(F${r}+IF(G${r}>0,G${r},F${r})-H${r})*H${r}*0.00785*(IF(I${r}>0,I${r}/1000,6))*IF(J${r}>0,J${r},K${r}),${it.weightKg || 0})`;
  }
  return it.weightKg ? String(it.weightKg) : '';
}

function buildRepairListRows(
  categories: WorkCategory[],
  workItems: WorkItem[],
  startRow: number
): { values: (string | number)[][]; areaRowIndices: number[]; categoryRowIndices: number[] } {
  const values: (string | number)[][] = [];
  const areaRowIndices: number[] = [];
  const categoryRowIndices: number[] = [];

  // Header Row (17 columns: A - Q)
  values.push([
    'No. Item',
    'Kategori',
    'Deskripsi Pekerjaan',
    'Keterangan',
    'Material / Spesifikasi',
    'D1 (L/P)',
    'D2 (W/L)',
    'D3 (Tebal)',
    'Panjang (dLen)',
    'D4 (Faktor)',
    'Qty',
    'Satuan',
    'Berat Tonase (kg)',
    'Harga Satuan (Rp)',
    'Total Biaya (Rp)',
    'Remark',
    'Progress (%)',
  ]);

  let rowPointer = startRow + 1;
  categories.forEach((cat) => {
    const catItems = workItems.filter((i) => i.categoryId === cat.id);
    if (catItems.length === 0) return;

    categoryRowIndices.push(rowPointer - 1);
    values.push([
      `${cat.code} - ${cat.name.toUpperCase()}`,
      '', '', '', '', '', '', '', '', '', '', '', '', '', '', '', '',
    ]);
    rowPointer++;

    catItems.forEach((it) => {
      const isArea = it.isAreaHeader || it.itemLevel === 1;
      const isSub = it.itemLevel === 2;

      let descText = it.description || '';
      if (isArea && !descText.includes('[AREA]')) {
        descText = `[AREA] ${descText}`;
        areaRowIndices.push(rowPointer - 1);
      } else if (isSub && !descText.includes('[SUB-SYSTEM]')) {
        descText = `[SUB-SYSTEM] ${descText}`;
      }

      const r = rowPointer;
      const weightFormula = buildWeightFormula(it, r);
      const totalCostFormula = it.unitPrice
        ? `=IF(AND(ISNUMBER(K${r}),ISNUMBER(N${r})),K${r}*N${r},${it.totalPrice || 0})`
        : it.totalPrice
        ? String(it.totalPrice)
        : '';

      values.push([
        it.itemNo || '',
        cat.name,
        descText,
        it.notes || '',
        it.type || '',
        it.d1 ? Number(it.d1) || it.d1 : '',
        it.d2 ? Number(it.d2) || it.d2 : '',
        it.d3 ? Number(it.d3) || it.d3 : '',
        it.dLen ? Number(it.dLen) || it.dLen : '',
        it.d4 ? Number(it.d4) || it.d4 : '',
        it.qty !== undefined && it.qty !== null ? it.qty : '',
        it.unit || '',
        weightFormula,
        it.unitPrice || '',
        totalCostFormula,
        it.remark || '',
        it.progressPercent !== undefined && it.progressPercent !== null ? it.progressPercent : '',
      ]);
      rowPointer++;
    });
  });

  return { values, areaRowIndices, categoryRowIndices };
}

export class GoogleSheetsService {
  /**
   * Get currently linked spreadsheet for a given project
   */
  public getLinkedSpreadsheet(projectId: string): LinkedSpreadsheet | null {
    try {
      const saved = localStorage.getItem(`${STORAGE_KEY_PREFIX}${projectId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.spreadsheetId) {
          parsed.spreadsheetUrl = getSafeGoogleSheetUrl(parsed.spreadsheetId, parsed.spreadsheetUrl);
        }
        return parsed;
      }
    } catch (e) {
      console.warn('Failed to get linked spreadsheet', e);
    }
    return null;
  }

  /**
   * Save linked spreadsheet reference
   */
  public saveLinkedSpreadsheet(projectId: string, linked: LinkedSpreadsheet): void {
    try {
      const safeLinked: LinkedSpreadsheet = {
        ...linked,
        spreadsheetUrl: getSafeGoogleSheetUrl(linked.spreadsheetId, linked.spreadsheetUrl),
      };
      localStorage.setItem(`${STORAGE_KEY_PREFIX}${projectId}`, JSON.stringify(safeLinked));
    } catch (e) {
      console.warn('Failed to save linked spreadsheet', e);
    }
  }

  /**
   * Remove linked spreadsheet reference
   */
  public unlinkSpreadsheet(projectId: string): void {
    try {
      localStorage.removeItem(`${STORAGE_KEY_PREFIX}${projectId}`);
    } catch (e) {
      console.warn('Failed to unlink spreadsheet', e);
    }
  }

  /**
   * Extract Spreadsheet ID from full URL or return ID directly
   */
  public parseSpreadsheetId(urlOrId: string): string | null {
    if (!urlOrId) return null;
    const clean = urlOrId.trim();
    const match = clean.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (match && match[1]) {
      return match[1];
    }
    if (/^[a-zA-Z0-9-_]{20,}$/.test(clean)) {
      return clean;
    }
    return null;
  }

  private handleSheetsHttpError(status: number, errJson: any, fallbackMessage: string): never {
    const msg = errJson?.error?.message || '';
    if (
      status === 401 ||
      status === 403 ||
      msg.toLowerCase().includes('scope') ||
      msg.toLowerCase().includes('permission') ||
      msg.toLowerCase().includes('invalid authentication')
    ) {
      clearGoogleAccessToken();
      throw new Error(
        'Sesi izin Google Sheets berakhir atau belum lengkap. Silakan klik "Sign in with Google" untuk menghubungkan ulang.'
      );
    }
    throw new Error(msg || fallbackMessage);
  }

  /**
   * List recent Google Spreadsheets from the user's Google Drive
   */
  public async listUserSpreadsheets(pageSize = 20): Promise<DriveSpreadsheetItem[]> {
    const token = await getGoogleAccessToken();
    if (!token) {
      throw new Error('Autentikasi Google diperlukan. Silakan masuk dengan Google terlebih dahulu.');
    }

    const q = encodeURIComponent(
      "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false"
    );
    const fields = encodeURIComponent('files(id, name, modifiedTime, webViewLink)');
    const orderBy = encodeURIComponent('modifiedTime desc');

    const res = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${q}&fields=${fields}&orderBy=${orderBy}&pageSize=${pageSize}&spaces=drive`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      this.handleSheetsHttpError(res.status, err, 'Gagal memuat daftar Google Sheets dari Drive.');
    }

    const data = await res.json();
    return (data.files || []).map((f: any) => ({
      id: f.id,
      name: f.name,
      modifiedTime: f.modifiedTime,
      webViewLink: getSafeGoogleSheetUrl(f.id, f.webViewLink),
    }));
  }

  /**
   * Fetch spreadsheet document metadata and all sheet tab names
   */
  public async fetchSpreadsheetMetadata(spreadsheetId: string): Promise<SpreadsheetMetadata> {
    const token = await getGoogleAccessToken();
    if (!token) {
      throw new Error('Autentikasi Google diperlukan untuk membaca metadata spreadsheet.');
    }

    const res = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,gridProperties)`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      this.handleSheetsHttpError(res.status, err, 'Gagal membaca metadata Google Spreadsheet.');
    }

    const meta = await res.json();
    const sheets: SheetTabInfo[] = (meta.sheets || []).map((s: any) => ({
      sheetId: s.properties?.sheetId ?? 0,
      title: s.properties?.title || 'Sheet1',
      rowCount: s.properties?.gridProperties?.rowCount,
    }));

    return {
      spreadsheetId: meta.spreadsheetId || spreadsheetId,
      spreadsheetUrl: getSafeGoogleSheetUrl(meta.spreadsheetId || spreadsheetId, meta.spreadsheetUrl),
      documentTitle: meta.properties?.title || `Spreadsheet (${spreadsheetId.slice(0, 8)})`,
      sheets,
    };
  }

  /**
   * Create a new formatted multi-tab Google Spreadsheet for direct online editing
   */
  public async createRepairListSpreadsheet(
    vessel: VesselSpec,
    categories: WorkCategory[],
    workItems: WorkItem[],
    schedule?: ProjectSchedule,
    opnameItems?: WorkItem[]
  ): Promise<LinkedSpreadsheet> {
    const token = await getGoogleAccessToken();
    if (!token) {
      throw new Error('Autentikasi Google diperlukan. Silakan login ke Google terlebih dahulu.');
    }

    const title = `Repair List & RAB - ${vessel.name || 'Shipyard'} (${vessel.projectNo || 'Proj'})`;
    const mainSheetTitle = 'Repair List & RAB';
    const summarySheetTitle = 'Ringkasan & Info Kapal';
    const opnameSheetTitle = 'Opname & Progres';

    const sheetsPayload: any[] = [
      {
        properties: {
          sheetId: 0,
          title: mainSheetTitle,
          gridProperties: {
            rowCount: Math.max(150, workItems.length + 60),
            columnCount: 17,
            frozenRowCount: 4,
          },
        },
      },
      {
        properties: {
          sheetId: 1,
          title: summarySheetTitle,
          gridProperties: {
            rowCount: 40,
            columnCount: 6,
          },
        },
      },
    ];

    if (opnameItems && opnameItems.length > 0) {
      sheetsPayload.push({
        properties: {
          sheetId: 2,
          title: opnameSheetTitle,
          gridProperties: {
            rowCount: Math.max(120, opnameItems.length + 40),
            columnCount: 17,
            frozenRowCount: 4,
          },
        },
      });
    }

    // 1. Create Spreadsheet
    const createRes = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        properties: { title },
        sheets: sheetsPayload,
      }),
    });

    if (!createRes.ok) {
      const err = await createRes.json().catch(() => ({}));
      this.handleSheetsHttpError(createRes.status, err, 'Gagal membuat Google Spreadsheet baru.');
    }

    const createdData = await createRes.json();
    const spreadsheetId = createdData.spreadsheetId;
    const spreadsheetUrl = getSafeGoogleSheetUrl(spreadsheetId, createdData.spreadsheetUrl);

    // 2. Prepare Main Tab Data Rows (Rows 1..3 banner + Row 4 header + Row 5+ data)
    const bannerRows: (string | number)[][] = [
      [`REPAIR LIST & ESTIMASI BIAYA (RAB GALANGAN) - ${(vessel.name || 'KAPAL').toUpperCase()}`],
      [
        `Kapal: ${vessel.name || '-'} | No. Proyek: ${vessel.projectNo || '-'} | Kelas: ${vessel.classification || '-'} | Owner: ${vessel.companyOwner || '-'} | Sync: ${new Date().toLocaleString('id-ID')}`,
      ],
      [],
    ];

    const { values: tableRows, areaRowIndices, categoryRowIndices } = buildRepairListRows(
      categories,
      workItems,
      4
    );
    const allMainValues = [...bannerRows, ...tableRows];
    const lastDataRow = Math.max(5, allMainValues.length);

    // Prepare Summary Tab Values with live formulas referencing 'Repair List & RAB'
    const leafItems = getMeasurableLeafItems(workItems);
    const totalLeafCost = leafItems.reduce((sum, i) => sum + (i.totalPrice || 0), 0);
    const summaryValues: (string | number)[][] = [
      [`RINGKASAN PROYEK & INFO KAPAL - ${(vessel.name || '').toUpperCase()}`],
      [],
      ['Parameter', 'Nilai', '', 'Metrik RAB & Teknis', 'Nilai Live Formula', 'Keterangan'],
      ['Nama Kapal', vessel.name || '-', '', 'Total Item Pekerjaan (Aktif)', countWorkItems(workItems), 'Mengikuti aturan hirarki Qty/Satuan'],
      ['No. Proyek', vessel.projectNo || '-', '', 'Total Tonase Baja (kg)', `=SUM('${mainSheetTitle}'!M5:M${lastDataRow})`, 'Otomatis terhitung dari sheet Repair List'],
      ['Pemilik (Owner)', vessel.companyOwner || '-', '', 'Total Biaya Dasar (DPP)', `=SUM('${mainSheetTitle}'!O5:O${lastDataRow})`, `Referensi awal: Rp ${totalLeafCost.toLocaleString('id-ID')}`],
      ['Klasifikasi', vessel.classification || '-', '', 'Overhead / Margin (5%)', '=E6*0.05', 'Estimasi standar galangan'],
      ['Tipe Kapal', vessel.vesselType || '-', '', 'PPN (11%)', '=(E6+E7)*0.11', 'Pajak Pertambahan Nilai'],
      ['Dimensi Utama', vessel.dimension || '-', '', 'Grand Total (Estimasi)', '=E6+E7+E8', 'Total RAB termasuk pajak'],
      ['Tanggal Docking', schedule?.dockingDate || '-', '', '', '', ''],
      ['Tanggal Undocking', schedule?.undockingDate || '-', '', '', '', ''],
      ['Lokasi Dock', schedule?.dockingPosition || '-', '', '', '', ''],
    ];

    const dataUpdates: any[] = [
      {
        range: `'${mainSheetTitle}'!A1:Q${allMainValues.length}`,
        values: allMainValues,
      },
      {
        range: `'${summarySheetTitle}'!A1:F${summaryValues.length}`,
        values: summaryValues,
      },
    ];

    if (opnameItems && opnameItems.length > 0) {
      const opnameBanner: (string | number)[][] = [
        [`OPNAME & VERIFIKASI PROGRES - ${(vessel.name || 'KAPAL').toUpperCase()}`],
        [`Disinkronkan: ${new Date().toLocaleString('id-ID')} | Edit progres/keterangan dan tarik kembali ke aplikasi.`],
        [],
      ];
      const { values: opnameRows } = buildRepairListRows(categories, opnameItems, 4);
      dataUpdates.push({
        range: `'${opnameSheetTitle}'!A1:Q${opnameBanner.length + opnameRows.length}`,
        values: [...opnameBanner, ...opnameRows],
      });
    }

    // 3. Batch Write Values
    const writeRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: dataUpdates,
        }),
      }
    );

    if (!writeRes.ok) {
      const err = await writeRes.json().catch(() => ({}));
      this.handleSheetsHttpError(writeRes.status, err, 'Spreadsheet dibuat tetapi gagal mengisi baris awal.');
    }

    // 4. Format Styles & Column Widths (Corporate Forest Green #03442C)
    try {
      const columnWidths = [70, 140, 290, 180, 130, 75, 75, 75, 85, 75, 70, 75, 115, 130, 145, 170, 90];
      const formatRequests: any[] = [
        {
          mergeCells: {
            range: { sheetId: 0, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 17 },
            mergeType: 'MERGE_ALL',
          },
        },
        {
          mergeCells: {
            range: { sheetId: 0, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 0, endColumnIndex: 17 },
            mergeType: 'MERGE_ALL',
          },
        },
        {
          repeatCell: {
            range: { sheetId: 0, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 17 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.012, green: 0.267, blue: 0.173 },
                horizontalAlignment: 'CENTER',
                verticalAlignment: 'MIDDLE',
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 12 },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment)',
          },
        },
        {
          repeatCell: {
            range: { sheetId: 0, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 0, endColumnIndex: 17 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.012, green: 0.267, blue: 0.173 },
                horizontalAlignment: 'CENTER',
                verticalAlignment: 'MIDDLE',
                wrapStrategy: 'WRAP',
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 9 },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment,verticalAlignment,wrapStrategy)',
          },
        },
        // Currency format on Harga Satuan (N) & Total Biaya (O)
        {
          repeatCell: {
            range: { sheetId: 0, startRowIndex: 4, endRowIndex: lastDataRow + 20, startColumnIndex: 13, endColumnIndex: 15 },
            cell: {
              userEnteredFormat: {
                numberFormat: { type: 'NUMBER', pattern: '#,##0' },
              },
            },
            fields: 'userEnteredFormat.numberFormat',
          },
        },
        // Tonnage format on M
        {
          repeatCell: {
            range: { sheetId: 0, startRowIndex: 4, endRowIndex: lastDataRow + 20, startColumnIndex: 12, endColumnIndex: 13 },
            cell: {
              userEnteredFormat: {
                numberFormat: { type: 'NUMBER', pattern: '#,##0.00' },
              },
            },
            fields: 'userEnteredFormat.numberFormat',
          },
        },
        ...columnWidths.map((pixelSize, idx) => ({
          updateDimensionProperties: {
            range: { sheetId: 0, dimension: 'COLUMNS', startIndex: idx, endIndex: idx + 1 },
            properties: { pixelSize },
            fields: 'pixelSize',
          },
        })),
        // Summary Sheet Header Style
        {
          repeatCell: {
            range: { sheetId: 1, startRowIndex: 2, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 6 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.012, green: 0.267, blue: 0.173 },
                textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true, fontSize: 10 },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        },
        {
          repeatCell: {
            range: { sheetId: 1, startRowIndex: 5, endRowIndex: 9, startColumnIndex: 4, endColumnIndex: 5 },
            cell: {
              userEnteredFormat: {
                numberFormat: { type: 'CURRENCY', pattern: '"Rp"#,##0' },
                textFormat: { bold: true },
              },
            },
            fields: 'userEnteredFormat(numberFormat,textFormat)',
          },
        },
      ];

      categoryRowIndices.forEach((rowIdx) => {
        formatRequests.push({
          repeatCell: {
            range: { sheetId: 0, startRowIndex: rowIdx, endRowIndex: rowIdx + 1, startColumnIndex: 0, endColumnIndex: 17 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.87, green: 0.94, blue: 0.9 },
                textFormat: { bold: true, fontSize: 10 },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        });
      });

      areaRowIndices.forEach((rowIdx) => {
        formatRequests.push({
          repeatCell: {
            range: { sheetId: 0, startRowIndex: rowIdx, endRowIndex: rowIdx + 1, startColumnIndex: 0, endColumnIndex: 17 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.95, green: 0.97, blue: 0.96 },
                textFormat: { bold: true },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        });
      });

      await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests: formatRequests }),
      });
    } catch (styleErr) {
      console.warn('Non-fatal error applying styles to Google Sheet', styleErr);
    }

    const availableSheets = sheetsPayload.map((s) => s.properties.title);
    return {
      spreadsheetId,
      spreadsheetUrl,
      title,
      sheetName: mainSheetTitle,
      availableSheets,
      lastSyncedAt: new Date().toISOString(),
      totalRows: workItems.length,
    };
  }

  /**
   * Read raw values from Google Spreadsheet with OAuth + metadata + Link-Shared fallback
   */
  public async fetchSpreadsheetRawData(
    spreadsheetId: string,
    sheetName?: string
  ): Promise<{
    documentTitle: string;
    sheetTitle: string;
    availableSheets: string[];
    rows: string[][];
  }> {
    const token = await getGoogleAccessToken();

    // Strategy 1: Official Google Sheets API v4 with Bearer token
    if (token) {
      let documentTitle = `Spreadsheet (${spreadsheetId.slice(0, 8)})`;
      let availableSheets: string[] = [];
      let targetSheet = sheetName;

      try {
        const meta = await this.fetchSpreadsheetMetadata(spreadsheetId);
        documentTitle = meta.documentTitle;
        availableSheets = meta.sheets.map((s) => s.title);
        if (!targetSheet || (availableSheets.length > 0 && !availableSheets.includes(targetSheet))) {
          targetSheet = availableSheets[0];
        }

        if (targetSheet) {
          const safeSheetRef = `'${targetSheet.replace(/'/g, "''")}'!A1:Z5000`;
          const valRes = await fetch(
            `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
              safeSheetRef
            )}?valueRenderOption=FORMATTED_VALUE`,
            {
              headers: { Authorization: `Bearer ${token}` },
            }
          );

          if (!valRes.ok) {
            const err = await valRes.json().catch(() => ({}));
            this.handleSheetsHttpError(valRes.status, err, 'Gagal membaca nilai sel dari Google Sheets.');
          }

          const data = await valRes.json();
          const rows: string[][] = (data.values || []).map((row: any[]) =>
            row.map((cell) => (cell !== null && cell !== undefined ? String(cell).trim() : ''))
          );
          return { documentTitle, sheetTitle: targetSheet, availableSheets, rows };
        }
      } catch (apiErr: any) {
        if (String(apiErr?.message || '').includes('Sesi izin Google Sheets')) {
          throw apiErr;
        }
        console.warn('API fetch attempt failed, trying link-shared fallback:', apiErr);
      }
    }

    // Strategy 2: Link-Shared / Web CSV Exporter fallback (only works for public "Anyone with link" sheets)
    try {
      const gvizUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv${
        sheetName ? `&sheet=${encodeURIComponent(sheetName)}` : ''
      }`;
      const exportRes = await fetch(gvizUrl);
      if (exportRes.ok) {
        const text = await exportRes.text();
        if (text && !text.includes('<!DOCTYPE html>') && text.length > 10) {
          const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
          const rows = lines.map((line) => {
            const cells: string[] = [];
            let inQuotes = false;
            let current = '';
            for (let i = 0; i < line.length; i++) {
              const char = line[i];
              if (char === '"') {
                if (inQuotes && line[i + 1] === '"') {
                  current += '"';
                  i++;
                } else {
                  inQuotes = !inQuotes;
                }
              } else if (char === ',' && !inQuotes) {
                cells.push(current.trim());
                current = '';
              } else {
                current += char;
              }
            }
            cells.push(current.trim());
            return cells;
          });

          if (rows.length > 0) {
            const tabTitle = sheetName || 'Sheet Utama';
            return {
              documentTitle: `Shared Sheet (${spreadsheetId.slice(0, 8)})`,
              sheetTitle: tabTitle,
              availableSheets: sheetName ? [sheetName] : [],
              rows,
            };
          }
        }
      }
    } catch (csvErr) {
      console.warn('CSV export fallback failed:', csvErr);
    }

    if (!token) {
      throw new Error(
        'Tidak dapat mengakses Google Spreadsheet. Silakan klik "Sign in with Google" atau pastikan akses spreadsheet disetel ke publik.'
      );
    }
    throw new Error('Spreadsheet tidak ditemukan atau Anda tidak memiliki izin akses.');
  }

  /**
   * Pull and Parse Google Sheets rows directly into validated WorkItem[] array
   */
  public async pullAndParseWorkItems(
    spreadsheetId: string,
    _projectId: string,
    categories: WorkCategory[],
    sheetName?: string
  ) {
    const { documentTitle, sheetTitle, availableSheets, rows } = await this.fetchSpreadsheetRawData(
      spreadsheetId,
      sheetName
    );

    if (rows.length === 0) {
      throw new Error('Google Spreadsheet kosong atau tidak memiliki data baris.');
    }

    const csvContent = rows
      .map((row) =>
        row
          .map((c) => {
            if (c.includes(',') || c.includes('"') || c.includes('\n')) {
              return `"${c.replace(/"/g, '""')}"`;
            }
            return c;
          })
          .join(',')
      )
      .join('\n');

    const virtualFile = new File([csvContent], `${sheetTitle}.csv`, { type: 'text/csv' });
    const { parseImportFile } = await import('../utils/fileImport');
    const parseResult = await parseImportFile(virtualFile, categories);

    return {
      documentTitle,
      sheetTitle,
      availableSheets,
      parseResult,
      rawRowCount: rows.length,
      previewRows: rows.slice(0, 25),
    };
  }

  /**
   * Push application work items directly to Google Sheets (Inline live update)
   */
  public async pushWorkItemsToSpreadsheet(
    spreadsheetId: string,
    sheetName: string,
    categories: WorkCategory[],
    workItems: WorkItem[],
    vessel?: VesselSpec
  ): Promise<{ updatedCells: number; targetSheetName: string }> {
    const token = await getGoogleAccessToken();
    if (!token) {
      throw new Error('Autentikasi Google diperlukan. Silakan masuk kembali dengan akun Google.');
    }

    // Verify target sheet exists from live metadata (never assume tab names)
    const meta = await this.fetchSpreadsheetMetadata(spreadsheetId);
    const availableTitles = meta.sheets.map((s) => s.title);
    const targetSheet = availableTitles.includes(sheetName)
      ? sheetName
      : availableTitles[0] || 'Repair List & RAB';

    const escapedTab = `'${targetSheet.replace(/'/g, "''")}'`;
    const { values } = buildRepairListRows(categories, workItems, 4);

    // Clear old table contents starting at Row 4
    const clearRange = encodeURIComponent(`${escapedTab}!A4:Q${Math.max(values.length + 30, 800)}`);
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${clearRange}:clear`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    if (!clearRes.ok) {
      const err = await clearRes.json().catch(() => ({}));
      this.handleSheetsHttpError(clearRes.status, err, 'Gagal membersihkan rentang sel sebelum sinkronisasi.');
    }

    const dataUpdates: any[] = [
      {
        range: `${escapedTab}!A4:Q${3 + values.length}`,
        values,
      },
    ];

    if (vessel) {
      dataUpdates.push({
        range: `${escapedTab}!A2:A2`,
        values: [
          [
            `Kapal: ${vessel.name || '-'} | No. Proyek: ${vessel.projectNo || '-'} | Kelas: ${vessel.classification || '-'} | Owner: ${vessel.companyOwner || '-'} | Sync: ${new Date().toLocaleString('id-ID')}`,
          ],
        ],
      });
    }

    const updateRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          valueInputOption: 'USER_ENTERED',
          data: dataUpdates,
        }),
      }
    );

    if (!updateRes.ok) {
      const err = await updateRes.json().catch(() => ({}));
      this.handleSheetsHttpError(updateRes.status, err, 'Gagal mengirim pembaruan data ke Google Sheets.');
    }

    const resData = await updateRes.json();
    return {
      updatedCells: resData.totalUpdatedCells || values.length * 17,
      targetSheetName: targetSheet,
    };
  }

  /**
   * Fetch spreadsheet data & metadata directly via Google Apps Script Web App URL (no OAuth popup needed)
   */
  public async fetchFromAppsScriptWebApp(
    appsScriptUrl: string,
    sheetName?: string
  ): Promise<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    documentTitle: string;
    sheetTitle: string;
    availableSheets: string[];
    rows: string[][];
  }> {
    const safeUrl = getSafeAppsScriptUrl(appsScriptUrl);
    if (!safeUrl) {
      throw new Error(
        'URL Web App Apps Script tidak valid. Gunakan format https://script.google.com/macros/s/.../exec'
      );
    }

    const query = sheetName ? `?sheetName=${encodeURIComponent(sheetName)}` : '';
    const res = await fetch(`${safeUrl}${query}`, {
      method: 'GET',
      redirect: 'follow',
    });

    if (!res.ok) {
      throw new Error(`Apps Script Web App merespons HTTP ${res.status}. Pastikan akses diatur ke "Anyone".`);
    }

    const data = await res.json().catch(() => null);
    if (!data || !data.success) {
      throw new Error(
        data?.error || 'Apps Script Web App belum mengembalikan JSON valid. Pastikan fungsi doGet(e) sudah dipasang & di-deploy.'
      );
    }

    const rows: string[][] = Array.isArray(data.rows)
      ? data.rows.map((r: any[]) =>
          Array.isArray(r) ? r.map((c) => (c !== null && c !== undefined ? String(c).trim() : '')) : []
        )
      : [];

    const ssId = String(data.spreadsheetId || '');
    return {
      spreadsheetId: ssId,
      spreadsheetUrl: getSafeGoogleSheetUrl(ssId, data.spreadsheetUrl),
      documentTitle: String(data.documentTitle || 'Google Spreadsheet'),
      sheetTitle: String(data.sheetTitle || sheetName || 'Repair List & RAB'),
      availableSheets: Array.isArray(data.availableSheets) ? data.availableSheets.map(String) : [],
      rows,
    };
  }

  /**
   * Pull & parse rows directly via Google Apps Script Web App URL
   */
  public async pullAndParseViaAppsScript(
    appsScriptUrl: string,
    categories: WorkCategory[],
    sheetName?: string
  ) {
    const { spreadsheetId, spreadsheetUrl, documentTitle, sheetTitle, availableSheets, rows } =
      await this.fetchFromAppsScriptWebApp(appsScriptUrl, sheetName);

    if (rows.length === 0) {
      throw new Error('Google Spreadsheet kosong atau tidak memiliki data baris.');
    }

    const csvContent = rows
      .map((row) =>
        row
          .map((c) => {
            if (c.includes(',') || c.includes('"') || c.includes('\n')) {
              return `"${c.replace(/"/g, '""')}"`;
            }
            return c;
          })
          .join(',')
      )
      .join('\n');

    const virtualFile = new File([csvContent], `${sheetTitle}.csv`, { type: 'text/csv' });
    const { parseImportFile } = await import('../utils/fileImport');
    const parseResult = await parseImportFile(virtualFile, categories);

    return {
      spreadsheetId,
      spreadsheetUrl,
      documentTitle,
      sheetTitle,
      availableSheets,
      parseResult,
      rawRowCount: rows.length,
      previewRows: rows.slice(0, 25),
    };
  }

  /**
   * Push work items directly into Google Sheets via Google Apps Script Web App doPost(e)
   */
  public async pushToAppsScriptWebApp(
    appsScriptUrl: string,
    sheetName: string,
    categories: WorkCategory[],
    workItems: WorkItem[],
    vessel?: VesselSpec
  ): Promise<{ updatedCells: number; targetSheetName: string }> {
    const safeUrl = getSafeAppsScriptUrl(appsScriptUrl);
    if (!safeUrl) {
      throw new Error(
        'URL Web App Apps Script tidak valid. Gunakan format https://script.google.com/macros/s/.../exec'
      );
    }

    const { values } = buildRepairListRows(categories, workItems, 4);
    const titleBanner = vessel
      ? `REPAIR LIST & ESTIMASI BIAYA (RAB GALANGAN) - ${(vessel.name || 'KAPAL').toUpperCase()}`
      : undefined;
    const subtitleBanner = vessel
      ? `Kapal: ${vessel.name || '-'} | No. Proyek: ${vessel.projectNo || '-'} | Kelas: ${vessel.classification || '-'} | Owner: ${vessel.companyOwner || '-'} | Sync: ${new Date().toLocaleString('id-ID')}`
      : undefined;

    // Use text/plain to send a CORS-simple POST request cleanly to Google Apps Script doPost(e)
    const res = await fetch(safeUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify({
        action: 'push',
        sheetName,
        titleBanner,
        subtitleBanner,
        rows: values,
      }),
    });

    if (!res.ok) {
      throw new Error(`Gagal mengirim ke Apps Script Web App (HTTP ${res.status}).`);
    }

    const data = await res.json().catch(() => null);
    if (!data || !data.success) {
      throw new Error(
        data?.error || 'Apps Script doPost(e) gagal memperbarui sheet. Pastikan deployment terbaru aktif.'
      );
    }

    return {
      updatedCells: Number(data.updatedCells || values.length * 17),
      targetSheetName: String(data.targetSheetName || sheetName),
    };
  }
}

export const googleSheetsService = new GoogleSheetsService();
