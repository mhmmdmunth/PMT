import express from 'express';
import cors from 'cors';

export function registerAppScriptApi(app: express.Express) {
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // Endpoint for Google Apps Script / External Webhooks to push or pull project work items
  app.post('/api/apps-script/sync', (req, res) => {
    try {
      const { secretKey, projectId, action, workItems, vessel } = req.body || {};

      // Optional shared secret verification for Google Apps Script webhooks
      const expectedSecret = process.env.APPS_SCRIPT_SECRET || 'shipyard_open_source_secret';
      if (secretKey && secretKey !== expectedSecret) {
        return res.status(401).json({ success: false, error: 'Unauthorized: Invalid secretKey' });
      }

      if (!projectId) {
        return res.status(400).json({ success: false, error: 'Missing projectId' });
      }

      if (action === 'push') {
        // External Google Apps Script pushing data into server
        console.log(`[AppsScript API] Received push for project ${projectId} with ${workItems?.length || 0} items.`);
        return res.json({
          success: true,
          message: `Successfully received ${workItems?.length || 0} work items for project ${projectId}`,
          timestamp: new Date().toISOString(),
        });
      }

      // Default action: pull / status check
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
    res.json({ status: 'ok', service: 'Shipyard Google Apps Script & Sheets Webhook Bridge' });
  });
}
