import express from 'express';
import cors from 'cors';

export function registerAppScriptApi(app: express.Express) {
  app.use('/api/apps-script', cors());
  app.use('/api/apps-script', express.json({ limit: '10mb' }));

  app.get('/api/apps-script/sync', (_req, res) => {
    return res.json({
      success: true,
      service: 'Shipyard Google Apps Script Bridge',
      status: 'ready',
      serverTime: new Date().toISOString(),
    });
  });

  // Endpoint for Google Apps Script / External Webhooks to push or pull project work items
  app.post('/api/apps-script/sync', (req, res) => {
    try {
      const { secretKey, projectId, action, workItems, rows, spreadsheetId, sheetName, vessel } = req.body || {};

      // Enforce shared secret only when APPS_SCRIPT_SECRET is configured in environment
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
        return res.json({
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

      return res.json({
        success: true,
        projectId,
        vesselName: vessel?.name || 'Shipyard Vessel',
        serverTime: new Date().toISOString(),
        message: 'Google Apps Script bridge endpoint is active and ready.',
      });
    } catch (err: any) {
      console.error('[AppsScript API Error]', err);
      return res.status(500).json({ success: false, error: err?.message || 'Internal server error' });
    }
  });

  app.get('/api/apps-script/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Shipyard Google Apps Script & Sheets Webhook Bridge',
      timestamp: new Date().toISOString(),
    });
  });
}
