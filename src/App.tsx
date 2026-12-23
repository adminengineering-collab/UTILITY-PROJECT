import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { FuelEntry, DailyFuelSummary, UtilityDailyRecord } from './types/boiler';
import { INITIAL_ENTRIES, INITIAL_STEAM_DATA, DEFAULT_GOOGLE_SHEET_URL } from './data/initialData';
import { calculateDailySummaries, formatDisplayDate, parseDateToIso, formatNumber } from './utils/calculations';
import { convertToGoogleSheetsCsvUrl, parseSpreadsheetText, fetchSpreadsheetContent } from './utils/spreadsheetSync';
import { playSyncChime } from './utils/soundNotification';
import { Header } from './components/Header';
import { CentralRealtimeSyncBanner } from './components/CentralRealtimeSyncBanner';
import { MetricCards } from './components/MetricCards';
import { DailyCostBreakdown } from './components/DailyCostBreakdown';
import { ChartsSection } from './components/ChartsSection';
import { UtilityDailyCharts } from './components/UtilityDailyCharts';
import { SpreadsheetTable } from './components/SpreadsheetTable';
import { AddRecordModal } from './components/AddRecordModal';
import { AuditExportModal } from './components/AuditExportModal';
import { RealtimeSyncSettingsModal, SyncLogItem } from './components/RealtimeSyncSettingsModal';
import { exportDetailToCsv } from './utils/exportCsv';
import {
  fetchCentralStatus,
  fetchCentralData,
  saveCentralDataToServer,
  saveCentralConfigToServer,
  refreshCentralFromServer,
  resetCentralDataOnServer,
} from './utils/centralSyncClient';
import { Filter, RotateCcw, CheckCircle, Radio, Calendar, X } from 'lucide-react';

const STORAGE_KEY_ENTRIES = 'boiler_fuel_entries_v8_realtime_replace';
const STORAGE_KEY_STEAM = 'boiler_steam_data_v8_realtime_replace';
const STORAGE_KEY_SHEET_URL = 'boiler_sheet_url_v1';
const STORAGE_KEY_LAST_SYNCED = 'boiler_last_synced_v1';
const STORAGE_KEY_AUTO_SYNC = 'boiler_auto_sync_v1';
const STORAGE_KEY_SYNC_INTERVAL_SEC = 'boiler_sync_interval_sec_v1';
const STORAGE_KEY_MERGE_MODE = 'boiler_merge_mode_v1';
const STORAGE_KEY_NOTIFY = 'boiler_notify_change_v1';

// Clean validator that strictly respects spreadsheet data without hardcoded mutations
function sanitizeEntries(rawEntries: FuelEntry[]): FuelEntry[] {
  if (!Array.isArray(rawEntries)) return [];
  return rawEntries.filter((e) => e && e.tanggal && (e.konsumsi > 0 || e.totalHarga > 0));
}

export default function App() {
  // Persistent State or Initial Seed Data (Full rows from official Google Sheet)
  const [entries, setEntries] = useState<FuelEntry[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_ENTRIES);
      if (saved) {
        const parsed: FuelEntry[] = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return sanitizeEntries(parsed);
        }
      }
    } catch (e) {
      console.error(e);
    }
    return sanitizeEntries(INITIAL_ENTRIES);
  });

  const [steamData, setSteamData] = useState<Record<string, number>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_STEAM);
      if (saved) {
        const parsed: Record<string, number> = JSON.parse(saved);
        return { ...INITIAL_STEAM_DATA, ...parsed };
      }
    } catch (e) {
      console.error(e);
    }
    return { ...INITIAL_STEAM_DATA };
  });

  const [poPrices, setPoPrices] = useState<Record<string, { wp: number; ck: number; dp: number }>>(() => {
    try {
      const saved = localStorage.getItem('taco_boiler_po_prices_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {};
  });

  const [avgPrices, setAvgPrices] = useState<Record<string, { ck: number; wp: number; dp: number; kp: number }>>(() => {
    try {
      const saved = localStorage.getItem('taco_boiler_avg_prices_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {};
  });

  const [utilityData, setUtilityData] = useState<Record<string, UtilityDailyRecord>>(() => {
    try {
      const saved = localStorage.getItem('taco_boiler_utility_data_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {};
  });

  // Real-Time Spreadsheet Sync State - Defaults to official Google Sheet so all computers connect out-of-the-box
  const [sheetUrl, setSheetUrl] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SHEET_URL);
      if (saved && saved.trim()) return saved.trim();
    } catch {
      return DEFAULT_GOOGLE_SHEET_URL;
    }
    return DEFAULT_GOOGLE_SHEET_URL;
  });

  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_LAST_SYNCED) || null;
    } catch {
      return null;
    }
  });

  const [autoSync, setAutoSync] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_AUTO_SYNC);
      return saved !== 'false';
    } catch {
      return true;
    }
  });

  const [syncIntervalSeconds, setSyncIntervalSeconds] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SYNC_INTERVAL_SEC);
      return saved ? parseInt(saved, 10) : 15; // 15 seconds default for fast real-time response
    } catch {
      return 15;
    }
  });

  const [mergeMode, setMergeMode] = useState<'replace' | 'merge'>(() => {
    try {
      return (localStorage.getItem(STORAGE_KEY_MERGE_MODE) as 'replace' | 'merge') || 'replace';
    } catch {
      return 'replace';
    }
  });

  const [notifyOnDataChange, setNotifyOnDataChange] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_NOTIFY) !== 'false';
    } catch {
      return true;
    }
  });

  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isRealtimeModalOpen, setIsRealtimeModalOpen] = useState<boolean>(false);
  const [nextSyncCountdown, setNextSyncCountdown] = useState<number>(syncIntervalSeconds);
  const [syncLogs, setSyncLogs] = useState<SyncLogItem[]>([]);

  // Ref to track previous count/total for change notifications & avoid stale closures
  const prevEntryCountRef = useRef(entries.length);
  const prevTotalKgRef = useRef(entries.reduce((acc, e) => acc + (e.konsumsi || 0), 0));
  const prevTotalHargaRef = useRef(entries.reduce((acc, e) => acc + (e.totalHarga || 0), 0));
  const lastServerUpdatedRef = useRef<number>(0);
  const isSyncingRef = useRef<boolean>(false);

  useEffect(() => {
    prevEntryCountRef.current = entries.length;
    prevTotalKgRef.current = entries.reduce((acc, e) => acc + (e.konsumsi || 0), 0);
    prevTotalHargaRef.current = entries.reduce((acc, e) => acc + (e.totalHarga || 0), 0);
  }, [entries]);

  // Initialize from Central Backend Server on mount so all visitors receive identical data
  useEffect(() => {
    let isMounted = true;
    async function initCentralData() {
      try {
        const central = await fetchCentralData();
        if (!isMounted) return;

        if (central.success && central.entries && central.entries.length > 0) {
          setEntries(sanitizeEntries(central.entries));
          if (central.steamData && Object.keys(central.steamData).length > 0) {
            setSteamData(central.steamData);
          }
          if (central.poPrices && Object.keys(central.poPrices).length > 0) {
            setPoPrices(central.poPrices);
            try {
              localStorage.setItem('taco_boiler_po_prices_v1', JSON.stringify(central.poPrices));
            } catch {
              // ignore
            }
          }
          if (central.avgPrices && Object.keys(central.avgPrices).length > 0) {
            setAvgPrices(central.avgPrices);
            try {
              localStorage.setItem('taco_boiler_avg_prices_v1', JSON.stringify(central.avgPrices));
            } catch {
              // ignore
            }
          }
          if (central.utilityData && Object.keys(central.utilityData).length > 0) {
            setUtilityData(central.utilityData);
            try {
              localStorage.setItem('taco_boiler_utility_data_v1', JSON.stringify(central.utilityData));
            } catch {
              // ignore
            }
          }
          if (central.sheetUrl) setSheetUrl(central.sheetUrl);
          if (central.lastSyncedAt) setLastSyncedAt(central.lastSyncedAt);
          if (central.lastUpdated) lastServerUpdatedRef.current = central.lastUpdated;
          setMergeMode('replace');
        } else {
          saveCentralDataToServer({
            sheetUrl: sheetUrl || DEFAULT_GOOGLE_SHEET_URL,
            entries: INITIAL_ENTRIES,
            steamData: INITIAL_STEAM_DATA,
            lastSyncedAt: new Date().toLocaleString('id-ID'),
            mergeMode: 'replace',
          }).then((res) => {
            if (res.lastUpdated) lastServerUpdatedRef.current = res.lastUpdated;
          });
        }
      } catch (err) {
        console.error('Initial central data fetch failed:', err);
      }
    }

    initCentralData();
    return () => { isMounted = false; };
  }, []);

  // Save to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ENTRIES, JSON.stringify(entries));
      localStorage.setItem(STORAGE_KEY_STEAM, JSON.stringify(steamData));
      localStorage.setItem(STORAGE_KEY_SHEET_URL, sheetUrl);
      if (lastSyncedAt) localStorage.setItem(STORAGE_KEY_LAST_SYNCED, lastSyncedAt);
      localStorage.setItem(STORAGE_KEY_AUTO_SYNC, autoSync ? 'true' : 'false');
      localStorage.setItem(STORAGE_KEY_SYNC_INTERVAL_SEC, syncIntervalSeconds.toString());
      localStorage.setItem(STORAGE_KEY_MERGE_MODE, mergeMode);
      localStorage.setItem(STORAGE_KEY_NOTIFY, notifyOnDataChange ? 'true' : 'false');
    } catch (e) {
      console.error(e);
    }
  }, [entries, steamData, sheetUrl, lastSyncedAt, autoSync, syncIntervalSeconds, mergeMode, notifyOnDataChange]);

  // Tab State - Clean 4 tabs
  const [activeTab, setActiveTab] = useState<'overview' | 'charts' | 'daily_breakdown' | 'spreadsheet'>('overview');

  // Filter State
  const [dateFilterPreset, setDateFilterPreset] = useState<'ALL' | 'LATEST' | 'LAST7' | 'CUSTOM'>('ALL');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<FuelEntry | null>(null);

  // Toast notification
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // Distinct suppliers for dropdowns
  const existingSuppliers = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => set.add(e.namaPt));
    return Array.from(set).sort();
  }, [entries]);

  // Compute sorted unique normalized ISO dates
  const uniqueDates = useMemo(() => {
    const set = new Set<string>();
    entries.forEach((e) => {
      const iso = parseDateToIso(e.tanggal);
      if (iso) set.add(iso);
    });
    return Array.from(set).sort();
  }, [entries]);

  // Compute available distinct months for fast toolbar filtering (e.g. Des 2025, Feb 2026, Mar 2026)
  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    uniqueDates.forEach((d) => {
      const ym = d.substring(0, 7);
      if (ym) months.add(ym);
    });
    const indonesianMonthNames: Record<string, string> = {
      '01': 'Januari',
      '02': 'Februari',
      '03': 'Maret',
      '04': 'April',
      '05': 'Mei',
      '06': 'Juni',
      '07': 'Juli',
      '08': 'Agustus',
      '09': 'September',
      '10': 'Oktober',
      '11': 'November',
      '12': 'Desember',
    };
    return Array.from(months).sort().map((ym) => {
      const parts = ym.split('-');
      if (parts.length === 2 && indonesianMonthNames[parts[1]]) {
        return { ym, label: `${indonesianMonthNames[parts[1]]} ${parts[0]}` };
      }
      return { ym, label: ym };
    });
  }, [uniqueDates]);

  const minAvailableDate = uniqueDates.length > 0 ? uniqueDates[0] : '';
  const maxAvailableDate = uniqueDates.length > 0 ? uniqueDates[uniqueDates.length - 1] : '';

  // Filter entries according to date filter
  const filteredEntries = useMemo(() => {
    if (dateFilterPreset === 'LATEST' && uniqueDates.length > 0) {
      const latestDate = uniqueDates[uniqueDates.length - 1];
      return entries.filter((e) => parseDateToIso(e.tanggal) === latestDate);
    }

    if (dateFilterPreset === 'LAST7' && uniqueDates.length > 0) {
      const recentDates = uniqueDates.slice(-7);
      return entries.filter((e) => recentDates.includes(parseDateToIso(e.tanggal)));
    }

    if (startDate || endDate) {
      return entries.filter((e) => {
        const iso = parseDateToIso(e.tanggal);
        if (startDate && iso < startDate) return false;
        if (endDate && iso > endDate) return false;
        return true;
      });
    }

    return entries;
  }, [entries, dateFilterPreset, uniqueDates, startDate, endDate]);

  // Calculate daily summaries for the active dataset
  const summaries = useMemo(() => {
    return calculateDailySummaries(filteredEntries, steamData);
  }, [filteredEntries, steamData]);

  // Handlers for Add / Edit
  const handleSaveEntry = (entryData: Partial<FuelEntry>, newSteamOut?: number) => {
    if (editingEntry) {
      setEntries((prev) =>
        prev.map((e) => (e.id === editingEntry.id ? ({ ...e, ...entryData } as FuelEntry) : e))
      );
      showToast('Baris data berhasil diperbarui.');
    } else {
      const newEntry: FuelEntry = {
        id: `entry-${Date.now()}`,
        no: entries.length + 1,
        namaPt: entryData.namaPt || 'SUPPLIER',
        bahanBakar: entryData.bahanBakar || 'WOOD PELLET',
        tanggal: entryData.tanggal || new Date().toISOString().slice(0, 10),
        mc: entryData.mc || 0,
        calori: entryData.calori || null,
        konsumsi: entryData.konsumsi || 0,
        harga: entryData.harga || 0,
        totalHarga: entryData.totalHarga || (entryData.konsumsi || 0) * (entryData.harga || 0),
      };
      setEntries((prev) => [...prev, newEntry]);
      showToast('Data pemakaian bahan bakar berhasil dicatat.');
    }

    if (entryData.tanggal && newSteamOut !== undefined) {
      setSteamData((prev) => ({
        ...prev,
        [entryData.tanggal!]: newSteamOut,
      }));
    }

    setEditingEntry(null);
  };

  const handleDeleteEntry = (id: string) => {
    if (window.confirm('Yakin ingin menghapus baris data transaksi ini?')) {
      setEntries((prev) => prev.filter((e) => e.id !== id));
      showToast('Baris transaksi telah dihapus.');
    }
  };

  const handleEditEntry = (entry: FuelEntry) => {
    setEditingEntry(entry);
    setIsAddModalOpen(true);
  };

  const handleImportCsv = (imported: FuelEntry[], newSteam: Record<string, number>) => {
    setEntries((prev) => [...prev, ...imported]);
    if (Object.keys(newSteam).length > 0) {
      setSteamData((prev) => ({ ...prev, ...newSteam }));
    }
    showToast(`Berhasil mengimpor ${imported.length} baris data dari CSV!`);
  };

  const handleUpdateEntryDate = (id: string, newDate: string) => {
    setEntries((prev) =>
      prev.map((e) => (e.id === id ? { ...e, tanggal: newDate } : e))
    );
    showToast(`Tanggal baris berhasil disesuaikan menjadi ${formatDisplayDate(newDate)}.`);
  };

  const handleResetOriginalData = () => {
    setEntries(INITIAL_ENTRIES);
    setSteamData(INITIAL_STEAM_DATA);
    setDateFilterPreset('ALL');
    const dates = Array.from(new Set(INITIAL_ENTRIES.map((e) => parseDateToIso(e.tanggal)).filter(Boolean))).sort();
    if (dates.length > 0) {
      setStartDate(dates[0]);
      setEndDate(dates[dates.length - 1]);
    }
    saveCentralDataToServer({
      sheetUrl,
      entries: INITIAL_ENTRIES,
      steamData: INITIAL_STEAM_DATA,
      lastSyncedAt: new Date().toLocaleTimeString('id-ID'),
      mergeMode: 'replace',
    }).then((res) => {
      if (res.lastUpdated) lastServerUpdatedRef.current = res.lastUpdated;
    });
    showToast(`Data asli spreadsheet berhasil dimuat ulang (${INITIAL_ENTRIES.length} baris transaksi)!`);
  };

  // Quick Update for Daily Steam Out - updates immediately in state, recalculates summaries & graphs
  const handleUpdateDailySteam = useCallback((date: string, newSteamOut: number) => {
    const isoDate = parseDateToIso(date);
    const displayDate = formatDisplayDate(date);
    setSteamData((prev) => {
      const updated = {
        ...prev,
        [isoDate]: newSteamOut,
        [displayDate]: newSteamOut,
      };
      try {
        localStorage.setItem(STORAGE_KEY_STEAM, JSON.stringify(updated));
      } catch (e) {
        console.error(e);
      }
      return updated;
    });
    showToast(`⚡ Steam Out tanggal ${displayDate} diubah ke ${newSteamOut} Ton. Grafik Kg/Ton Steam otomatis diperbarui!`);
  }, [showToast]);

  // Quick Update for Daily Fuel Consumption - updates entries, recalculates summaries & graphs
  const handleUpdateDailyFuel = useCallback((date: string, fuelType: FuelEntry['bahanBakar'], newKonsumsi: number) => {
    const isoDate = parseDateToIso(date);
    const displayDate = formatDisplayDate(date);
    setEntries((prev) => {
      const idx = prev.findIndex((e) => parseDateToIso(e.tanggal) === isoDate && e.bahanBakar === fuelType);
      if (idx >= 0) {
        const copy = [...prev];
        const old = copy[idx];
        const newTotal = newKonsumsi * (old.harga || 1700);
        copy[idx] = { ...old, konsumsi: newKonsumsi, totalHarga: newTotal };
        return copy;
      } else {
        const newEntry: FuelEntry = {
          id: `entry-${Date.now()}`,
          no: prev.length + 1,
          namaPt: 'SUPPLIER OPERASIONAL',
          bahanBakar: fuelType,
          tanggal: isoDate,
          mc: 6.5,
          calori: 4200,
          konsumsi: newKonsumsi,
          harga: 1700,
          totalHarga: newKonsumsi * 1700,
        };
        return [...prev, newEntry];
      }
    });
    showToast(`⚡ Pemakaian ${fuelType} tanggal ${displayDate} diubah ke ${formatNumber(newKonsumsi)} kg. Grafik otomatis diperbarui!`);
  }, [showToast]);

  // REAL-TIME SYNC EXECUTION ENGINE
  const handlePerformSync = useCallback(async (isSilent = false, overrideUrl?: string) => {
    const targetUrl = (overrideUrl || sheetUrl || DEFAULT_GOOGLE_SHEET_URL).trim();
    if (!targetUrl || isSyncingRef.current) return;

    isSyncingRef.current = true;
    setIsSyncing(true);
    const startTime = Date.now();
    const timeFormatted = new Date().toLocaleTimeString('id-ID');

    try {
      let nextEntries: FuelEntry[] = [];
      let nextSteam: Record<string, number> = {};
      let nextPoPrices: Record<string, { wp: number; ck: number; dp: number }> | undefined;
      let nextAvgPrices: Record<string, { ck: number; wp: number; dp: number; kp: number }> | undefined;
      let nextUtilityData: Record<string, UtilityDailyRecord> | undefined;
      let syncedViaServer = false;

      // Prefer server-side fetch for Google Sheets URLs (no CORS issues, shares state across devices)
      if (!targetUrl.includes('script.google.com')) {
        const serverRes = await refreshCentralFromServer(targetUrl);
        if (serverRes.success && serverRes.entries && serverRes.entries.length > 0) {
          nextEntries = sanitizeEntries(serverRes.entries);
          nextSteam = serverRes.steamData || {};
          nextPoPrices = serverRes.poPrices;
          nextAvgPrices = serverRes.avgPrices;
          nextUtilityData = serverRes.utilityData;
          if (serverRes.lastUpdated) {
            lastServerUpdatedRef.current = serverRes.lastUpdated;
          }
          syncedViaServer = true;
        }
      }

      // Fallback or Apps Script direct browser fetch
      if (!syncedViaServer) {
        const text = await fetchSpreadsheetContent(targetUrl);
        const parseResult = parseSpreadsheetText(text);

        if (parseResult.errors && parseResult.errors.length > 0 && parseResult.entries.length === 0) {
          throw new Error(parseResult.errors[0]);
        }

        if (parseResult.entries.length === 0) {
          throw new Error('Tidak ada baris data valid yang terbaca dari spreadsheet.');
        }

        nextEntries = parseResult.entries;
        nextSteam = parseResult.steamData;
        nextPoPrices = parseResult.poPrices;
        nextAvgPrices = parseResult.avgPrices;
        nextUtilityData = parseResult.utilityData;
      }

      const durationMs = Date.now() - startTime;

      // Smart check if data changed or rows added
      const previousCount = prevEntryCountRef.current;
      const newCount = nextEntries.length;
      const countDelta = newCount - previousCount;

      const prevTotalKg = prevTotalKgRef.current;
      const newTotalKg = nextEntries.reduce((acc, e) => acc + (e.konsumsi || 0), 0);
      const prevTotalHarga = prevTotalHargaRef.current;
      const newTotalHarga = nextEntries.reduce((acc, e) => acc + (e.totalHarga || 0), 0);
      const hasAddedRows = countDelta > 0;
      const hasModifiedData =
        countDelta !== 0 ||
        Math.abs(newTotalKg - prevTotalKg) > 0.01 ||
        Math.abs(newTotalHarga - prevTotalHarga) > 1;

      // Mode replace: Hapus data lama dan gantikan dengan data spreadsheet terbaru secara utuh
      setEntries(nextEntries);
      if (Object.keys(nextSteam).length > 0) {
        setSteamData(nextSteam);
      }
      if (nextPoPrices && Object.keys(nextPoPrices).length > 0) {
        setPoPrices(nextPoPrices);
        try {
          localStorage.setItem('taco_boiler_po_prices_v1', JSON.stringify(nextPoPrices));
        } catch {
          // ignore
        }
      }
      if (nextAvgPrices && Object.keys(nextAvgPrices).length > 0) {
        setAvgPrices(nextAvgPrices);
        try {
          localStorage.setItem('taco_boiler_avg_prices_v1', JSON.stringify(nextAvgPrices));
        } catch {
          // ignore
        }
      }
      if (nextUtilityData && Object.keys(nextUtilityData).length > 0) {
        setUtilityData(nextUtilityData);
        try {
          localStorage.setItem('taco_boiler_utility_data_v1', JSON.stringify(nextUtilityData));
        } catch {
          // ignore
        }
      }

      // Only reset date filter on explicit manual sync when user requested reset
      if (!isSilent && dateFilterPreset === 'ALL') {
        setStartDate('');
        setEndDate('');
      }

      prevEntryCountRef.current = newCount;
      prevTotalKgRef.current = newTotalKg;
      prevTotalHargaRef.current = newTotalHarga;

      const timestamp = new Date().toLocaleString('id-ID', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
      setLastSyncedAt(timestamp);

      // Persist to central server when fetched client-side and changed
      if (!syncedViaServer && hasModifiedData) {
        saveCentralDataToServer({
          sheetUrl: targetUrl,
          entries: nextEntries,
          steamData: nextSteam,
          poPrices: nextPoPrices,
          avgPrices: nextAvgPrices,
          utilityData: nextUtilityData,
          lastSyncedAt: timestamp,
          mergeMode,
        }).then((res) => {
          if (res.lastUpdated) lastServerUpdatedRef.current = res.lastUpdated;
        });
      }

      // Add to log
      const newLog: SyncLogItem = {
        id: `log-${Date.now()}`,
        timestamp: timeFormatted,
        status: 'success',
        message: `${newCount} baris tersinkronkan (${hasAddedRows ? `+${countDelta} baris baru` : hasModifiedData ? 'data diperbarui' : 'sinkron'})`,
        rowCount: newCount,
        durationMs,
      };
      setSyncLogs((prev) => [newLog, ...prev.slice(0, 19)]);

      if (hasAddedRows) {
        if (notifyOnDataChange) playSyncChime();
        showToast(`⚡ Auto-Sync: Terdeteksi penambahan data di Spreadsheet (+${countDelta} baris baru)! Total: ${newCount} baris.`);
      } else if (hasModifiedData) {
        if (notifyOnDataChange) playSyncChime();
        showToast(`⚡ Auto-Sync: Data transaksi di Spreadsheet berhasil disinkronkan (${newCount} baris).`);
      } else if (!isSilent) {
        showToast(`Data sudah mutakhir (terhubung ${newCount} baris).`);
      }
    } catch (err: any) {
      console.error('Realtime sync error:', err);
      const newLog: SyncLogItem = {
        id: `log-${Date.now()}`,
        timestamp: timeFormatted,
        status: 'error',
        message: err.message || 'Gagal tersinkronisasi',
      };
      setSyncLogs((prev) => [newLog, ...prev.slice(0, 19)]);
      if (!isSilent) {
        showToast(`Koneksi Gagal: ${err.message || 'Periksa izin akses Google Sheets.'}`);
      }
    } finally {
      isSyncingRef.current = false;
      setIsSyncing(false);
      setNextSyncCountdown(syncIntervalSeconds);
    }
  }, [sheetUrl, mergeMode, syncIntervalSeconds, dateFilterPreset, notifyOnDataChange, showToast]);

  // Immediate live sync on mount from Google Spreadsheet so any computer is instantly up-to-date
  const initialSyncTriggeredRef = useRef(false);
  useEffect(() => {
    if (!initialSyncTriggeredRef.current) {
      initialSyncTriggeredRef.current = true;
      const targetUrl = (sheetUrl || DEFAULT_GOOGLE_SHEET_URL).trim();
      handlePerformSync(true, targetUrl).catch(console.warn);
    }
  }, [handlePerformSync, sheetUrl]);

  // Active Background Auto-Sync Countdown Timer & Central Server Poller
  useEffect(() => {
    let pollerActive = true;

    // Check central backend server for changes every 3 seconds so all visitors stay 100% in sync
    const centralCheckInterval = setInterval(async () => {
      if (!pollerActive) return;
      try {
        const status = await fetchCentralStatus();
        if (status.success && status.lastUpdated > lastServerUpdatedRef.current) {
          const fresh = await fetchCentralData();
          if (fresh.success && fresh.entries && fresh.entries.length > 0) {
            lastServerUpdatedRef.current = fresh.lastUpdated || status.lastUpdated;
            const sanitized = sanitizeEntries(fresh.entries);
            setEntries(sanitized); // Hapus data lama, gantikan dengan data baru
            if (fresh.steamData) setSteamData(fresh.steamData); // Hapus steam lama, gantikan dengan data baru
            if (fresh.poPrices && Object.keys(fresh.poPrices).length > 0) {
              setPoPrices(fresh.poPrices);
              try {
                localStorage.setItem('taco_boiler_po_prices_v1', JSON.stringify(fresh.poPrices));
              } catch {
                // ignore
              }
            }
            if (fresh.avgPrices && Object.keys(fresh.avgPrices).length > 0) {
              setAvgPrices(fresh.avgPrices);
              try {
                localStorage.setItem('taco_boiler_avg_prices_v1', JSON.stringify(fresh.avgPrices));
              } catch {
                // ignore
              }
            }
            if (fresh.utilityData && Object.keys(fresh.utilityData).length > 0) {
              setUtilityData(fresh.utilityData);
              try {
                localStorage.setItem('taco_boiler_utility_data_v1', JSON.stringify(fresh.utilityData));
              } catch {
                // ignore
              }
            }
            if (fresh.sheetUrl) setSheetUrl(fresh.sheetUrl);
            if (fresh.lastSyncedAt) setLastSyncedAt(fresh.lastSyncedAt);
            setMergeMode('replace');
            if (notifyOnDataChange) playSyncChime();
            showToast(`⚡ Real-Time Sync: Spreadsheet diperbarui (${fresh.entries.length} baris).`);
          }
        }
      } catch {
        // Silent catch on network blip
      }
    }, 3000);

    const timer = setInterval(() => {
      setNextSyncCountdown((prev) => {
        if (prev <= 1) {
          if (!isSyncingRef.current && autoSync) {
            handlePerformSync(true);
          }
          return syncIntervalSeconds;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      pollerActive = false;
      clearInterval(centralCheckInterval);
      clearInterval(timer);
    };
  }, [autoSync, sheetUrl, syncIntervalSeconds, handlePerformSync, notifyOnDataChange, showToast]);

  // Instant Sync on Tab Focus / Window Visibility Change
  useEffect(() => {
    if (!autoSync || !sheetUrl.trim()) return;

    const handleFocus = () => {
      if (!isSyncingRef.current) {
        handlePerformSync(true);
        setNextSyncCountdown(syncIntervalSeconds);
      }
    };

    window.addEventListener('focus', handleFocus);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && !isSyncingRef.current) {
        handlePerformSync(true);
        setNextSyncCountdown(syncIntervalSeconds);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [autoSync, sheetUrl, syncIntervalSeconds, handlePerformSync]);

  const handleToggleAutoSyncQuick = useCallback(() => {
    setAutoSync((prev) => {
      const next = !prev;
      setNextSyncCountdown(syncIntervalSeconds);
      showToast(next ? `Auto-Sync Aktif: memeriksa penambahan data setiap ${syncIntervalSeconds} detik.` : 'Auto-Sync dijeda.');
      return next;
    });
  }, [syncIntervalSeconds, showToast]);

  const handleResetData = () => {
    if (window.confirm('Reset data ke default awal (sesuai template spreadsheet asli)?')) {
      setEntries(INITIAL_ENTRIES);
      setSteamData(INITIAL_STEAM_DATA);
      setDateFilterPreset('ALL');
      setStartDate('');
      setEndDate('');
      saveCentralDataToServer({
        sheetUrl,
        entries: INITIAL_ENTRIES,
        steamData: INITIAL_STEAM_DATA,
        lastSyncedAt: new Date().toLocaleTimeString('id-ID'),
        mergeMode: 'replace',
      }).then((res) => {
        if (res.lastUpdated) lastServerUpdatedRef.current = res.lastUpdated;
      });
      showToast('Data berhasil di-reset ke template spreadsheet awal.');
    }
  };

  const handleAlignDatesWithSheet = () => {
    if (uniqueDates.length > 0) {
      setDateFilterPreset('ALL');
      setStartDate(uniqueDates[0]);
      setEndDate(uniqueDates[uniqueDates.length - 1]);
      showToast(`Rentang tanggal disesuaikan dengan spreadsheet: ${formatDisplayDate(uniqueDates[0])} s/d ${formatDisplayDate(uniqueDates[uniqueDates.length - 1])}`);
    }
  };

  // Period label
  const periodText = useMemo(() => {
    if (summaries.length === 0) return 'Tidak ada data';
    if (summaries.length === 1) return `Tanggal ${summaries[0].displayTanggal}`;
    return `${summaries[0].displayTanggal} s/d ${summaries[summaries.length - 1].displayTanggal}`;
  }, [summaries]);

  const dateFilterBar = (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-700 flex items-center gap-1.5 mr-1">
              <Filter className="w-3.5 h-3.5 text-amber-500" />
              <span>Filter Periode:</span>
            </span>

            {/* Presets */}
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg">
              <button
                onClick={() => {
                  setDateFilterPreset('ALL');
                  setStartDate('');
                  setEndDate('');
                }}
                className={`px-2.5 py-1 text-xs rounded transition-colors ${
                  dateFilterPreset === 'ALL' && !startDate && !endDate
                    ? 'bg-white text-slate-900 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua Data
              </button>

              <select
                value={dateFilterPreset === 'CUSTOM' && availableMonths.some((m) => startDate.startsWith(m.ym)) ? startDate.substring(0, 7) : ''}
                onChange={(e) => {
                  const ym = e.target.value;
                  if (!ym) {
                    setDateFilterPreset('ALL');
                    setStartDate('');
                    setEndDate('');
                  } else {
                    setStartDate(`${ym}-01`);
                    setEndDate(`${ym}-31`);
                    setDateFilterPreset('CUSTOM');
                  }
                }}
                className={`px-2.5 py-1 text-xs rounded border transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                  dateFilterPreset === 'CUSTOM' && availableMonths.some((m) => startDate.startsWith(m.ym))
                    ? 'bg-amber-500 text-white font-bold border-amber-500 shadow-xs'
                    : 'bg-white text-slate-700 font-medium border-slate-200 hover:border-slate-300'
                }`}
                aria-label="Pilih Bulan"
              >
                <option value="" className="bg-white text-slate-700 font-medium">
                  Pilih Bulan...
                </option>
                {availableMonths.map((m) => (
                  <option key={m.ym} value={m.ym} className="bg-white text-slate-900 font-medium">
                    {m.label}
                  </option>
                ))}
              </select>

              <button
                onClick={() => {
                  setDateFilterPreset('LAST7');
                  setStartDate('');
                  setEndDate('');
                }}
                className={`px-2.5 py-1 text-xs rounded transition-colors ${
                  dateFilterPreset === 'LAST7'
                    ? 'bg-white text-slate-900 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                7 Hari Terakhir
              </button>
              <button
                onClick={() => {
                  setDateFilterPreset('LATEST');
                  setStartDate('');
                  setEndDate('');
                }}
                className={`px-2.5 py-1 text-xs rounded transition-colors ${
                  dateFilterPreset === 'LATEST'
                    ? 'bg-white text-slate-900 font-semibold shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hari Terakhir
              </button>
            </div>

            {/* Custom Date Pickers */}
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={startDate}
                min={minAvailableDate}
                max={maxAvailableDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setDateFilterPreset('CUSTOM');
                }}
                className="px-2 py-1 border border-slate-300 rounded text-slate-700 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                title={`Tanggal Mulai (Data: ${formatDisplayDate(minAvailableDate)} - ${formatDisplayDate(maxAvailableDate)})`}
              />
              <span className="text-slate-400 font-medium">-</span>
              <input
                type="date"
                value={endDate}
                min={minAvailableDate}
                max={maxAvailableDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setDateFilterPreset('CUSTOM');
                }}
                className="px-2 py-1 border border-slate-300 rounded text-slate-700 text-xs bg-white focus:outline-none focus:ring-1 focus:ring-amber-500"
                title={`Tanggal Selesai (Data: ${formatDisplayDate(minAvailableDate)} - ${formatDisplayDate(maxAvailableDate)})`}
              />
              {(startDate || endDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setStartDate('');
                    setEndDate('');
                    setDateFilterPreset('ALL');
                  }}
                  className="px-2 py-1 text-xs text-rose-600 hover:text-rose-800 bg-rose-50 hover:bg-rose-100 rounded border border-rose-200 flex items-center gap-1 transition-colors"
                  title="Hapus filter rentang tanggal"
                >
                  <X className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Right info / reset */}
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-mono">
              Periode: <strong className="text-slate-800">{periodText}</strong> ({summaries.length} hari · {filteredEntries.length} transaksi)
            </span>

            <button
              onClick={handleResetData}
              className="text-xs text-slate-400 hover:text-slate-700 flex items-center gap-1 transition-colors"
              title="Reset ke data awal spreadsheet"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Reset Template</span>
            </button>
          </div>
        </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-lg shadow-xl border border-slate-700 flex items-center gap-2 text-xs animate-in slide-in-from-bottom duration-200">
          <CheckCircle className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Header */}
      <Header
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenAddModal={() => {
          setEditingEntry(null);
          setIsAddModalOpen(true);
        }}
        onOpenExportModal={() => setIsExportModalOpen(true)}
        onOpenRealtimeSettings={() => setIsRealtimeModalOpen(true)}
        onPerformSync={() => handlePerformSync(false)}
        isSyncing={isSyncing}
        hasGoogleSheetConnected={Boolean(sheetUrl)}
        lastSyncedAt={lastSyncedAt}
        autoSync={autoSync}
        syncIntervalSeconds={syncIntervalSeconds}
        dateRangeText={periodText}
        nextSyncCountdown={nextSyncCountdown}
        onToggleAutoSyncQuick={handleToggleAutoSyncQuick}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
        {/* Real-time Centralized Spreadsheet Synchronization Banner */}
        <CentralRealtimeSyncBanner
          entriesCount={entries.length}
          isSyncing={isSyncing}
          onPerformSync={() => handlePerformSync(false)}
          onOpenSettings={() => setIsRealtimeModalOpen(true)}
          lastSyncedAt={lastSyncedAt}
          sheetUrl={sheetUrl}
        />


        {/* Empty filter result warning */}
        {summaries.length === 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-6 text-center space-y-3">
            <div className="w-10 h-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
              <Filter className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-800">Tidak ada data untuk rentang tanggal yang dipilih</h4>
              <p className="text-xs text-slate-600 mt-1">
                Data transaksi yang tersimpan berada di rentang tanggal {formatDisplayDate(minAvailableDate)} s/d {formatDisplayDate(maxAvailableDate)}.
              </p>
            </div>
            <button
              onClick={() => {
                setDateFilterPreset('ALL');
                setStartDate('');
                setEndDate('');
              }}
              className="px-3.5 py-1.5 text-xs font-semibold bg-amber-500 hover:bg-amber-600 text-slate-900 rounded-lg transition-colors shadow-xs"
            >
              Tampilkan Semua Data
            </button>
          </div>
        )}

        {/* Global Filter Bar (for non-chart tabs) */}
        {activeTab !== 'overview' && activeTab !== 'charts' && dateFilterBar}

        {/* TAB 1: OVERVIEW / RINGKASAN EKSEKUTIF */}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <MetricCards summaries={summaries} />
            <ChartsSection
              summaries={summaries}
              poPrices={poPrices}
              avgPrices={avgPrices}
              dateFilterBar={dateFilterBar}
              onUpdateDailySteam={handleUpdateDailySteam}
              onUpdateDailyFuel={handleUpdateDailyFuel}
              onPerformSync={() => handlePerformSync(false)}
              isSyncing={isSyncing}
              lastSyncedAt={lastSyncedAt}
            />
            <UtilityDailyCharts
              utilityData={utilityData}
              filterStartDate={startDate}
              filterEndDate={endDate}
              dateFilterPreset={dateFilterPreset}
              lastSyncedAt={lastSyncedAt}
            />
          </div>
        )}

        {/* TAB 2: INTERACTIVE CHARTS */}
        {activeTab === 'charts' && (
          <div className="space-y-6">
            <ChartsSection
              summaries={summaries}
              poPrices={poPrices}
              avgPrices={avgPrices}
              dateFilterBar={dateFilterBar}
              onUpdateDailySteam={handleUpdateDailySteam}
              onUpdateDailyFuel={handleUpdateDailyFuel}
              onPerformSync={() => handlePerformSync(false)}
              isSyncing={isSyncing}
              lastSyncedAt={lastSyncedAt}
            />
            <UtilityDailyCharts
              utilityData={utilityData}
              filterStartDate={startDate}
              filterEndDate={endDate}
              dateFilterPreset={dateFilterPreset}
              lastSyncedAt={lastSyncedAt}
            />
            <DailyCostBreakdown
              summaries={summaries}
              poPrices={poPrices}
              avgPrices={avgPrices}
              onUpdateDailySteam={handleUpdateDailySteam}
              onUpdateDailyFuel={handleUpdateDailyFuel}
            />
          </div>
        )}

        {/* TAB 3: DAILY CONSUMPTION & COST MATRIX */}
        {activeTab === 'daily_breakdown' && (
          <div className="space-y-6">
            <MetricCards summaries={summaries} />
            <DailyCostBreakdown
              summaries={summaries}
              poPrices={poPrices}
              avgPrices={avgPrices}
              onUpdateDailySteam={handleUpdateDailySteam}
              onUpdateDailyFuel={handleUpdateDailyFuel}
            />
          </div>
        )}

        {/* TAB 4: SPREADSHEET TABLE (NEW FORMAT MATCHING SPREADSHEET OPERASIONAL) */}
        {activeTab === 'spreadsheet' && (
          <div className="space-y-6">
            <SpreadsheetTable
              summaries={summaries}
              entries={filteredEntries}
              steamDataMap={steamData}
              onOpenRealtimeSettings={() => setIsRealtimeModalOpen(true)}
            />
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200 bg-white py-4 text-center text-xs text-slate-500">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div>
            TACO Group Engineering & Boiler Utility Monitoring · Biomass Fuel Management System
          </div>
          <div className="flex items-center gap-3 text-slate-400">
            <span>Standar Audit ISO 50001</span>
            <span>·</span>
            <span>Cangkang Sawit · Wood Pellet · Dust Pellet · Kopi Pellet</span>
          </div>
        </div>
      </footer>

      {/* Add / Edit Record Modal */}
      <AddRecordModal
        isOpen={isAddModalOpen}
        onClose={() => {
          setIsAddModalOpen(false);
          setEditingEntry(null);
        }}
        onSave={handleSaveEntry}
        editingEntry={editingEntry}
        currentSteamOut={editingEntry ? steamData[editingEntry.tanggal] : undefined}
        existingSuppliers={existingSuppliers}
      />

      {/* Audit Export Modal */}
      <AuditExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        summaries={summaries}
        entries={filteredEntries}
        steamDataMap={steamData}
      />

      {/* Real-time Sync Settings Modal */}
      <RealtimeSyncSettingsModal
        isOpen={isRealtimeModalOpen}
        onClose={() => setIsRealtimeModalOpen(false)}
        sheetUrl={sheetUrl}
        onSaveSheetUrl={(url) => {
          setSheetUrl(url);
          saveCentralConfigToServer({ sheetUrl: url, mergeMode }).catch(console.error);
        }}
        autoSync={autoSync}
        onToggleAutoSync={(enabled, intervalSec) => {
          setAutoSync(enabled);
          setSyncIntervalSeconds(intervalSec);
          setNextSyncCountdown(intervalSec);
          showToast(`Sinkronisasi real-time ${enabled ? `diaktifkan (setiap ${intervalSec} detik)` : 'dinonaktifkan'}.`);
        }}
        syncIntervalSeconds={syncIntervalSeconds}
        lastSyncedAt={lastSyncedAt}
        onForceSyncNow={() => handlePerformSync(false)}
        isSyncing={isSyncing}
        syncLogs={syncLogs}
        nextSyncCountdown={nextSyncCountdown}
        notifyOnDataChange={notifyOnDataChange}
        onToggleNotify={setNotifyOnDataChange}
        mergeMode={mergeMode}
        onSetMergeMode={(mode) => {
          setMergeMode(mode);
          saveCentralConfigToServer({ sheetUrl, mergeMode: mode }).catch(console.error);
        }}
        onApplyData={(newEntries, newSteamData) => {
          let finalEntries = newEntries;
          if (mergeMode === 'replace') {
            setEntries(newEntries);
          } else {
            const map = new Map<string, FuelEntry>();
            entries.forEach((e) => map.set(`${e.tanggal}-${e.bahanBakar}-${e.namaPt}`, e));
            newEntries.forEach((e) => map.set(`${e.tanggal}-${e.bahanBakar}-${e.namaPt}`, e));
            finalEntries = Array.from(map.values());
            setEntries(finalEntries);
          }
          let finalSteam = steamData;
          if (newSteamData && Object.keys(newSteamData).length > 0) {
            finalSteam = { ...steamData, ...newSteamData };
            setSteamData(finalSteam);
          }
          const now = new Date().toLocaleTimeString('id-ID');
          setLastSyncedAt(now);

          // Persist to central backend server so all visitors immediately reflect the updated row count
          saveCentralDataToServer({
            sheetUrl,
            entries: finalEntries,
            steamData: finalSteam,
            lastSyncedAt: now,
            mergeMode,
          }).then((res) => {
            if (res.lastUpdated) lastServerUpdatedRef.current = res.lastUpdated;
          });

          // Align date filters so newly applied records (August & September) are visible immediately
          const dates = Array.from(new Set(newEntries.map((e) => parseDateToIso(e.tanggal)).filter(Boolean))).sort();
          if (dates.length > 0) {
            setStartDate(dates[0]);
            setEndDate(dates[dates.length - 1]);
            setDateFilterPreset('ALL');
          }
          showToast(`Berhasil menerapkan ${newEntries.length} baris data transaksi ke dashboard!`);
        }}
        onResetOriginalData={handleResetOriginalData}
      />
    </div>
  );
}
