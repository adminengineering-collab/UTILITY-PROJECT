import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import { parseSpreadsheetText, convertToGoogleSheetsCsvUrl } from './src/utils/spreadsheetSync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_FILE = path.join(__dirname, 'central-sync-data.json');
const BACKUP_PARSED_FILE = path.join(__dirname, 'parsed-sheet-data.json');
export const DEFAULT_SHEET_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vReX157LTj_RETKc9vFI40-e-FeAWoH2HaN5VprAWNju_gPpWvEB-W72QJ4oEOohP9clWRLXWmQe_R_/pub?output=csv";

interface CentralSyncData {
  sheetUrl: string;
  lastSyncedAt: string | null;
  lastUpdated: number;
  entries: any[];
  steamData: Record<string, number>;
  poPrices?: Record<string, { wp: number; ck: number; dp: number }>;
  avgPrices?: Record<string, { ck: number; wp: number; dp: number; kp: number }>;
  utilityData?: Record<string, any>;
  rowCount: number;
  mergeMode: 'replace' | 'merge';
}

function loadCentralData(): CentralSyncData {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const content = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(content);
      if (parsed && typeof parsed === 'object' && Array.isArray(parsed.entries) && parsed.entries.length >= 200) {
        return {
          sheetUrl: parsed.sheetUrl || DEFAULT_SHEET_URL,
          lastSyncedAt: parsed.lastSyncedAt || null,
          lastUpdated: parsed.lastUpdated || Date.now(),
          entries: parsed.entries,
          steamData: parsed.steamData || {},
          poPrices: parsed.poPrices || {},
          avgPrices: parsed.avgPrices || {},
          utilityData: parsed.utilityData || {},
          rowCount: parsed.entries.length,
          mergeMode: parsed.mergeMode || 'replace',
        };
      }
    }
  } catch (err) {
    console.error('Error reading central-sync-data.json:', err);
  }

  // Fallback to parsed-sheet-data.json if central-sync-data is empty or small
  try {
    if (fs.existsSync(BACKUP_PARSED_FILE)) {
      const backup = JSON.parse(fs.readFileSync(BACKUP_PARSED_FILE, 'utf-8'));
      if (backup && Array.isArray(backup.entries) && backup.entries.length >= 200) {
        return {
          sheetUrl: DEFAULT_SHEET_URL,
          lastSyncedAt: new Date().toLocaleString('id-ID'),
          lastUpdated: Date.now(),
          entries: backup.entries,
          steamData: backup.steamData || {},
          rowCount: backup.entries.length,
          mergeMode: 'replace',
        };
      }
    }
  } catch (err) {
    console.error('Error reading backup parsed file:', err);
  }

  return {
    sheetUrl: DEFAULT_SHEET_URL,
    lastSyncedAt: null,
    lastUpdated: Date.now(),
    entries: [],
    steamData: {},
    rowCount: 0,
    mergeMode: 'replace',
  };
}

function saveCentralData(data: CentralSyncData) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Error writing central-sync-data.json:', err);
  }
}

let centralState: CentralSyncData = loadCentralData();

let isServerSyncRunning = false;

// Server-side direct Google Sheets live synchronizer
async function syncServerFromSpreadsheet(overrideUrl?: string): Promise<boolean> {
  if (isServerSyncRunning) return false;
  const targetUrl = (overrideUrl || centralState.sheetUrl || DEFAULT_SHEET_URL).trim();
  if (!targetUrl) return false;

  isServerSyncRunning = true;
  try {
    const csvUrl = convertToGoogleSheetsCsvUrl(targetUrl);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    const res = await fetch(`${csvUrl}${csvUrl.includes('?') ? '&' : '?'}_t=${Date.now()}`, {
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache',
        Pragma: 'no-cache',
      },
    });
    clearTimeout(timeout);

    if (!res.ok) {
      console.warn(`[Server Sync] Google Sheet HTTP ${res.status}`);
      return false;
    }

    const text = await res.text();
    const parsed = parseSpreadsheetText(text);

    if (parsed.entries && parsed.entries.length > 0) {
      const oldKg = centralState.entries.reduce((a, b) => a + (b.konsumsi || 0), 0);
      const newKg = parsed.entries.reduce((a, b) => a + (b.konsumsi || 0), 0);
      const oldHarga = centralState.entries.reduce((a, b) => a + (b.totalHarga || 0), 0);
      const newHarga = parsed.entries.reduce((a, b) => a + (b.totalHarga || 0), 0);
      const rowCountChanged = centralState.entries.length !== parsed.entries.length;
      const kgChanged = Math.abs(oldKg - newKg) > 0.01;
      const hargaChanged = Math.abs(oldHarga - newHarga) > 1;
      const steamChanged = JSON.stringify(centralState.steamData) !== JSON.stringify(parsed.steamData || {});
      const poChanged = JSON.stringify(centralState.poPrices || {}) !== JSON.stringify(parsed.poPrices || {});
      const avgChanged = JSON.stringify(centralState.avgPrices || {}) !== JSON.stringify(parsed.avgPrices || {});
      const utilityChanged = JSON.stringify(centralState.utilityData || {}) !== JSON.stringify(parsed.utilityData || {});
      const isInitial = centralState.entries.length === 0;

      if (rowCountChanged || kgChanged || hargaChanged || steamChanged || poChanged || avgChanged || utilityChanged || isInitial) {
        centralState.sheetUrl = targetUrl;
        centralState.entries = parsed.entries;
        centralState.steamData = parsed.steamData || {};
        centralState.poPrices = parsed.poPrices || {};
        centralState.avgPrices = parsed.avgPrices || {};
        centralState.utilityData = parsed.utilityData || {};
        centralState.rowCount = parsed.entries.length;
        centralState.lastSyncedAt = new Date().toLocaleString('id-ID');
        centralState.lastUpdated = Date.now();
        centralState.mergeMode = 'replace';
        saveCentralData(centralState);
        console.log(`[Server Sync] Detected changes in spreadsheet! Replaced with ${parsed.entries.length} fresh rows.`);
        return true;
      }
    }
  } catch (err: any) {
    console.error('[Server Sync] Failed to fetch Google Sheet:', err.message);
  } finally {
    isServerSyncRunning = false;
  }
  return false;
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '25mb' }));

  // Status check for lightweight polling
  app.get('/api/sync/status', (_req, res) => {
    res.json({
      success: true,
      hasData: centralState.entries.length > 0,
      sheetUrl: centralState.sheetUrl || DEFAULT_SHEET_URL,
      lastSyncedAt: centralState.lastSyncedAt,
      lastUpdated: centralState.lastUpdated,
      rowCount: centralState.entries.length,
      mergeMode: centralState.mergeMode,
    });
  });

  // Get full synchronized dataset for all visitors
  app.get('/api/sync/data', (_req, res) => {
    res.json({
      success: true,
      sheetUrl: centralState.sheetUrl || DEFAULT_SHEET_URL,
      lastSyncedAt: centralState.lastSyncedAt,
      lastUpdated: centralState.lastUpdated,
      entries: centralState.entries,
      steamData: centralState.steamData,
      poPrices: centralState.poPrices || {},
      avgPrices: centralState.avgPrices || {},
      utilityData: centralState.utilityData || {},
      rowCount: centralState.entries.length,
      mergeMode: centralState.mergeMode,
    });
  });

  // Force refresh directly from Google Sheets and return full dataset
  app.post('/api/sync/refresh', async (req, res) => {
    const { sheetUrl } = req.body || {};
    const updated = await syncServerFromSpreadsheet(sheetUrl);
    res.json({
      success: centralState.entries.length > 0,
      updated,
      entries: centralState.entries,
      steamData: centralState.steamData,
      poPrices: centralState.poPrices || {},
      avgPrices: centralState.avgPrices || {},
      utilityData: centralState.utilityData || {},
      rowCount: centralState.entries.length,
      lastUpdated: centralState.lastUpdated,
      lastSyncedAt: centralState.lastSyncedAt,
      sheetUrl: centralState.sheetUrl,
      mergeMode: centralState.mergeMode,
    });
  });

  // Update central sync data (called when a client syncs or updates data)
  app.post('/api/sync/save', (req, res) => {
    try {
      const { sheetUrl, entries, steamData, poPrices, avgPrices, utilityData, lastSyncedAt, mergeMode } = req.body;

      const oldKg = centralState.entries.reduce((a, b) => a + (b.konsumsi || 0), 0);
      const oldHarga = centralState.entries.reduce((a, b) => a + (b.totalHarga || 0), 0);
      const newEntries = Array.isArray(entries) && entries.length > 0 ? entries : centralState.entries;
      const newKg = newEntries.reduce((a: number, b: any) => a + (b.konsumsi || 0), 0);
      const newHarga = newEntries.reduce((a: number, b: any) => a + (b.totalHarga || 0), 0);

      const nextSteam =
        steamData && typeof steamData === 'object' && Object.keys(steamData).length > 0
          ? mergeMode === 'merge'
            ? { ...centralState.steamData, ...steamData }
            : steamData
          : centralState.steamData;

      const dataChanged =
        newEntries.length !== centralState.entries.length ||
        Math.abs(newKg - oldKg) > 0.01 ||
        Math.abs(newHarga - oldHarga) > 1 ||
        JSON.stringify(nextSteam) !== JSON.stringify(centralState.steamData) ||
        (poPrices && JSON.stringify(poPrices) !== JSON.stringify(centralState.poPrices || {})) ||
        (avgPrices && JSON.stringify(avgPrices) !== JSON.stringify(centralState.avgPrices || {})) ||
        (utilityData && JSON.stringify(utilityData) !== JSON.stringify(centralState.utilityData || {}));

      if (typeof sheetUrl === 'string' && sheetUrl.trim()) {
        centralState.sheetUrl = sheetUrl.trim();
      }
      if (Array.isArray(entries) && entries.length > 0) {
        centralState.entries = entries;
        centralState.rowCount = entries.length;
      }
      centralState.steamData = nextSteam;
      if (poPrices && typeof poPrices === 'object') {
        centralState.poPrices = poPrices;
      }
      if (avgPrices && typeof avgPrices === 'object') {
        centralState.avgPrices = avgPrices;
      }
      if (utilityData && typeof utilityData === 'object') {
        centralState.utilityData = utilityData;
      }
      if (lastSyncedAt) {
        centralState.lastSyncedAt = lastSyncedAt;
      }
      centralState.mergeMode = mergeMode || 'replace';

      if (dataChanged) {
        centralState.lastUpdated = Date.now();
        saveCentralData(centralState);
      }

      res.json({
        success: true,
        rowCount: centralState.entries.length,
        lastUpdated: centralState.lastUpdated,
        lastSyncedAt: centralState.lastSyncedAt,
      });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message || 'Gagal menyimpan data terpusat.' });
    }
  });

  // Update only config (sheetUrl, auto-merge mode)
  app.post('/api/sync/config', (req, res) => {
    try {
      const { sheetUrl, mergeMode } = req.body;
      if (typeof sheetUrl === 'string' && sheetUrl.trim()) {
        centralState.sheetUrl = sheetUrl.trim();
      }
      if (mergeMode) {
        centralState.mergeMode = mergeMode;
      }
      centralState.lastUpdated = Date.now();
      saveCentralData(centralState);

      // Trigger background sync with the new sheet URL immediately
      syncServerFromSpreadsheet(centralState.sheetUrl).catch(console.error);

      res.json({ success: true, sheetUrl: centralState.sheetUrl, mergeMode: centralState.mergeMode });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Reset central data back to default official sheet
  app.post('/api/sync/reset', async (_req, res) => {
    centralState.sheetUrl = DEFAULT_SHEET_URL;
    await syncServerFromSpreadsheet(DEFAULT_SHEET_URL);
    res.json({
      success: true,
      message: 'Data terpusat berhasil di-reset ke template resmi.',
      rowCount: centralState.entries.length,
    });
  });

  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.resolve(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${PORT}`);
    // Initial sync from Google Sheets on boot
    syncServerFromSpreadsheet().catch(console.error);
    // Background real-time auto-sync from Google Sheets every 5 seconds
    setInterval(() => {
      syncServerFromSpreadsheet().catch(console.error);
    }, 5000);
  });
}

startServer();
