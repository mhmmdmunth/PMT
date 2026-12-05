export default function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  if (req.method === 'GET') {
    return res.status(200).json({
      success: true,
      service: 'Shipyard Google Apps Script Bridge',
      status: 'ready',
      serverTime: new Date().toISOString(),
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const { secretKey, projectId, action, workItems, rows, spreadsheetId, sheetName, vessel } = body;

    const configuredSecret = process.env.APPS_SCRIPT_SECRET;
    if (configuredSecret && secretKey !== configuredSecret) {
      return res.status(401).json({ success: false, error: 'Unauthorized: Invalid secretKey' });
    }

    if (!projectId || typeof projectId !== 'string' || projectId.length > 128) {
      return res.status(400).json({ success: false, error: 'Missing or invalid projectId' });
    }

    if (action === 'push') {
      const rowCount = Array.isArray(rows) ? rows.length : 0;
      const itemCount = Array.isArray(workItems) ? workItems.length : 0;
      return res.status(200).json({
        success: true,
        projectId,
        spreadsheetId: spreadsheetId || null,
        sheetName: sheetName || null,
        rowsReceived: rowCount,
        itemsReceived: itemCount,
        message: `Successfully received ${rowCount || itemCount} entries for project ${projectId}`,
        timestamp: new Date().toISOString(),
      });
    }

    return res.status(200).json({
      success: true,
      projectId,
      vesselName: vessel?.name || 'Shipyard Vessel',
      serverTime: new Date().toISOString(),
      message: 'Google Apps Script bridge endpoint is active and ready.',
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Internal server error',
    });
  }
}
