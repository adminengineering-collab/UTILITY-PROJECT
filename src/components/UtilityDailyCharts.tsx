import React, { useMemo, useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  ComposedChart,
  Bar,
  Line,
  Cell,
  ReferenceLine,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Droplets, Zap, Wind, ArrowUpDown, Calendar, TrendingUp, TrendingDown, BarChart3 } from 'lucide-react';
import { UtilityDailyRecord } from '../types/boiler';
import { formatNumber, formatRupiah, formatDisplayDate } from '../utils/calculations';

interface UtilityDailyChartsProps {
  utilityData: Record<string, UtilityDailyRecord>;
  filterStartDate?: string;
  filterEndDate?: string;
  dateFilterPreset?: 'ALL' | 'LATEST' | 'LAST7' | 'CUSTOM';
  lastSyncedAt?: string | null;
}

const MONTH_NAMES: Record<string, string> = {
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

const MONTH_SHORT_LABELS: Record<string, string> = {
  '01': 'JAN',
  '02': 'FEB',
  '03': 'MAR',
  '04': 'APR',
  '05': 'MEI',
  '06': 'JUN',
  '07': 'JUL',
  '08': 'AGU',
  '09': 'SEP',
  '10': 'OKT',
  '11': 'NOV',
  '12': 'DES',
};

const formatMonthLabel = (ym: string) => {
  const [year, month] = ym.split('-');
  if (year && month && MONTH_NAMES[month]) {
    return `${MONTH_NAMES[month]} ${year}`;
  }
  return ym;
};

const formatShortMonth = (ym: string, multiYear: boolean) => {
  const [year, month] = ym.split('-');
  const short = MONTH_SHORT_LABELS[month] || month;
  return multiYear && year ? `${short} '${year.slice(2)}` : short;
};

interface MonthlyUtilityItem {
  ym: string;
  shortMonth: string;
  monthLabel: string;
  days: number;
  totalQty: number;
  totalRp: number;
  avgQty: number;
  avgRp: number;
}

interface MonthlyUtilitySeries {
  list: MonthlyUtilityItem[];
  overallAvgQty: number;
  overallAvgRp: number;
  highest: MonthlyUtilityItem | null;
  lowest: MonthlyUtilityItem | null;
  hasData: boolean;
}

function buildMonthlyUtilitySeries(
  records: UtilityDailyRecord[],
  qtyKey: 'listrikKwh' | 'airM3' | 'udaraM3',
  rpKey: 'listrikRp' | 'airRp' | 'udaraRp',
  monthKeys: string[],
  multiYear: boolean
): MonthlyUtilitySeries {
  const acc: Record<string, { days: number; totalQty: number; totalRp: number }> = {};
  monthKeys.forEach((m) => {
    acc[m] = { days: 0, totalQty: 0, totalRp: 0 };
  });

  records.forEach((r) => {
    const ym = r.tanggal.substring(0, 7);
    if (!acc[ym]) acc[ym] = { days: 0, totalQty: 0, totalRp: 0 };
    const qty = Number(r[qtyKey] || 0);
    const rp = Number(r[rpKey] || 0);
    if (qty > 0 || rp > 0) {
      acc[ym].days += 1;
      acc[ym].totalQty += qty;
      acc[ym].totalRp += rp;
    }
  });

  const list: MonthlyUtilityItem[] = Object.keys(acc)
    .sort()
    .map((ym) => {
      const a = acc[ym];
      return {
        ym,
        shortMonth: formatShortMonth(ym, multiYear),
        monthLabel: formatMonthLabel(ym),
        days: a.days,
        totalQty: a.totalQty,
        totalRp: a.totalRp,
        avgQty: a.days > 0 ? Math.round(a.totalQty / a.days) : 0,
        avgRp: a.days > 0 ? Math.round(a.totalRp / a.days) : 0,
      };
    });

  const valid = list.filter((item) => item.avgQty > 0);
  if (valid.length === 0) {
    return {
      list,
      overallAvgQty: 0,
      overallAvgRp: 0,
      highest: null,
      lowest: null,
      hasData: false,
    };
  }

  let highest = valid[0];
  let lowest = valid[0];
  valid.forEach((item) => {
    if (item.avgQty > highest.avgQty) highest = item;
    if (item.avgQty < lowest.avgQty) lowest = item;
  });

  const sumAvgQty = valid.reduce((s, x) => s + x.avgQty, 0);
  const sumAvgRp = valid.reduce((s, x) => s + x.avgRp, 0);

  return {
    list,
    overallAvgQty: Math.round(sumAvgQty / valid.length),
    overallAvgRp: Math.round(sumAvgRp / valid.length),
    highest,
    lowest,
    hasData: true,
  };
}

interface MonthlyUtilityTooltipProps {
  active?: boolean;
  payload?: any[];
  unit: string;
  barLabel: string;
  lineMode: 'qty' | 'rp';
  barColor: string;
}

const MonthlyUtilityTooltip: React.FC<MonthlyUtilityTooltipProps> = ({
  active,
  payload,
  unit,
  barLabel,
  lineMode,
  barColor,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload as MonthlyUtilityItem | undefined;
  if (!item) return null;

  return (
    <div className="bg-slate-900 text-white rounded-lg shadow-xl border border-slate-700 p-3 min-w-[220px] text-[11px]">
      <div className="font-bold text-white pb-1.5 mb-1.5 border-b border-slate-700 flex items-center justify-between gap-3">
        <span>{item.monthLabel}</span>
        <span className="font-mono text-[10px] text-slate-400">{item.days} hari data</span>
      </div>
      <div className="space-y-1 font-mono">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-xs inline-block" style={{ backgroundColor: barColor }} />
            {barLabel}
          </span>
          <span className="font-bold text-white">
            {formatNumber(item.avgQty)} {unit}/hr
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-300 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full inline-block bg-slate-200" />
            {lineMode === 'rp' ? 'Rata-rata Biaya' : 'Total Pemakaian'}
          </span>
          <span className="font-bold text-slate-100">
            {lineMode === 'rp'
              ? `${formatRupiah(item.avgRp)}/hr`
              : `${formatNumber(item.totalQty)} ${unit}`}
          </span>
        </div>
        <div className="pt-1 mt-1 border-t border-slate-700 flex items-center justify-between gap-4 text-[10px]">
          <span className="text-slate-400">
            {lineMode === 'rp' ? 'Total Biaya Bulan' : 'Rata-rata Biaya/hr'}
          </span>
          <span className="text-amber-300 font-semibold">
            {lineMode === 'rp' ? formatRupiah(item.totalRp) : formatRupiah(item.avgRp)}
          </span>
        </div>
      </div>
    </div>
  );
};

const formatCompactRp = (val: number) => {
  if (val >= 1_000_000_000) return `Rp${(val / 1_000_000_000).toFixed(1)}M`;
  if (val >= 1_000_000) return `Rp${(val / 1_000_000).toFixed(0)}jt`;
  if (val >= 1_000) return `Rp${(val / 1_000).toFixed(0)}rb`;
  return `Rp${val}`;
};

const formatCompactQty = (val: number) => {
  if (val >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}jt`;
  if (val >= 1_000) return `${(val / 1_000).toFixed(0)}rb`;
  return `${Math.round(val)}`;
};

interface UtilityBarTooltipProps {
  active?: boolean;
  payload?: any[];
  unit: string;
  qtyLabel: string;
  priceLabel: string;
  qtyKey: string;
  priceKey: string;
  accentColor: string;
}

const UtilityBarTooltip: React.FC<UtilityBarTooltipProps> = ({
  active,
  payload,
  unit,
  qtyLabel,
  priceLabel,
  qtyKey,
  priceKey,
  accentColor,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  if (!row) return null;
  const qty = Number(row[qtyKey] || 0);
  const price = Number(row[priceKey] || 0);
  const unitRate = qty > 0 && price > 0 ? Math.round(price / qty) : 0;

  return (
    <div className="bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl shadow-lg p-3 min-w-[210px] text-xs">
      <div className="font-bold text-slate-900 pb-1.5 mb-2 border-b border-slate-100 flex items-center justify-between gap-3">
        <span>{row.displayTanggal}</span>
        <span className="font-mono text-[10px] text-slate-400">{row.tanggal}</span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs inline-block" style={{ backgroundColor: accentColor }} />
            {qtyLabel}
          </span>
          <span className="font-mono font-bold text-slate-900">
            {formatNumber(qty)} {unit}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-slate-600 flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs inline-block bg-slate-800" />
            {priceLabel}
          </span>
          <span className="font-mono font-bold text-slate-900">{formatRupiah(price)}</span>
        </div>
        {unitRate > 0 && (
          <div className="pt-1.5 mt-1 border-t border-slate-100 flex items-center justify-between gap-4 text-[11px]">
            <span className="text-slate-500">Tarif rata-rata</span>
            <span className="font-mono font-semibold text-slate-700">
              {formatRupiah(unitRate)}/{unit}
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

interface UtilityStats {
  totalQty: number;
  totalRp: number;
  avgQty: number;
  avgRp: number;
  avgUnitRate: number;
  highest: { displayTanggal: string; qty: number; rp: number } | null;
  lowest: { displayTanggal: string; qty: number; rp: number } | null;
  countWithData: number;
}

function computeStats(
  rows: Array<{ displayTanggal: string } & Record<string, any>>,
  qtyKey: string,
  rpKey: string
): UtilityStats {
  const valid = rows.filter((r) => (r[qtyKey] || 0) > 0 || (r[rpKey] || 0) > 0);
  if (valid.length === 0) {
    return {
      totalQty: 0,
      totalRp: 0,
      avgQty: 0,
      avgRp: 0,
      avgUnitRate: 0,
      highest: null,
      lowest: null,
      countWithData: 0,
    };
  }
  const totalQty = valid.reduce((s, r) => s + (r[qtyKey] || 0), 0);
  const totalRp = valid.reduce((s, r) => s + (r[rpKey] || 0), 0);
  let highest = valid[0];
  let lowest = valid[0];
  valid.forEach((r) => {
    const val = r[qtyKey] || 0;
    if (val > (highest[qtyKey] || 0)) highest = r;
    if (val > 0 && ((lowest[qtyKey] || 0) === 0 || val < (lowest[qtyKey] || 0))) lowest = r;
  });
  return {
    totalQty,
    totalRp,
    avgQty: Math.round(totalQty / valid.length),
    avgRp: Math.round(totalRp / valid.length),
    avgUnitRate: totalQty > 0 && totalRp > 0 ? Math.round(totalRp / totalQty) : 0,
    highest: {
      displayTanggal: highest.displayTanggal,
      qty: highest[qtyKey] || 0,
      rp: highest[rpKey] || 0,
    },
    lowest: {
      displayTanggal: lowest.displayTanggal,
      qty: lowest[qtyKey] || 0,
      rp: lowest[rpKey] || 0,
    },
    countWithData: valid.length,
  };
}

export const UtilityDailyCharts: React.FC<UtilityDailyChartsProps> = ({
  utilityData,
  filterStartDate = '',
  filterEndDate = '',
  dateFilterPreset = 'ALL',
  lastSyncedAt,
}) => {
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [monthlyLineMode, setMonthlyLineMode] = useState<'qty' | 'rp'>('qty');

  const allRecords = useMemo(() => {
    return Object.values(utilityData || {})
      .filter((r) => r && r.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(r.tanggal))
      .sort((a, b) => a.tanggal.localeCompare(b.tanggal));
  }, [utilityData]);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    allRecords.forEach((r) => set.add(r.tanggal.substring(0, 7)));
    return Array.from(set).sort().map((ym) => ({ ym, label: formatMonthLabel(ym) }));
  }, [allRecords]);

  // Default to the latest month that actually has utility data so daily bars are legible immediately
  const [localMonth, setLocalMonth] = useState<string>('');

  useEffect(() => {
    if (availableMonths.length > 0 && !localMonth) {
      setLocalMonth(availableMonths[availableMonths.length - 1].ym);
    } else if (
      availableMonths.length > 0 &&
      localMonth !== 'ALL' &&
      !availableMonths.some((m) => m.ym === localMonth)
    ) {
      setLocalMonth(availableMonths[availableMonths.length - 1].ym);
    }
  }, [availableMonths, localMonth]);

  // Check if global filter explicitly narrows dates
  const isGlobalFiltered =
    dateFilterPreset === 'LATEST' ||
    dateFilterPreset === 'LAST7' ||
    Boolean(filterStartDate || filterEndDate);

  const chartRows = useMemo(() => {
    let filtered = allRecords;

    if (dateFilterPreset === 'LATEST' && allRecords.length > 0) {
      filtered = [allRecords[allRecords.length - 1]];
    } else if (dateFilterPreset === 'LAST7' && allRecords.length > 0) {
      filtered = allRecords.slice(-7);
    } else if (filterStartDate || filterEndDate) {
      filtered = allRecords.filter((r) => {
        if (filterStartDate && r.tanggal < filterStartDate) return false;
        if (filterEndDate && r.tanggal > filterEndDate) return false;
        return true;
      });
    } else if (localMonth && localMonth !== 'ALL') {
      filtered = allRecords.filter((r) => r.tanggal.startsWith(localMonth));
    }

    const ordered = sortOrder === 'asc' ? [...filtered] : [...filtered].reverse();

    return ordered.map((r) => {
      const displayTanggal = formatDisplayDate(r.tanggal);
      const shortLabel =
        localMonth === 'ALL' && !isGlobalFiltered
          ? displayTanggal.slice(0, 5) // DD/MM
          : displayTanggal.slice(0, 2); // DD
      return {
        ...r,
        displayTanggal,
        shortLabel,
      };
    });
  }, [allRecords, dateFilterPreset, filterStartDate, filterEndDate, localMonth, sortOrder, isGlobalFiltered]);

  const airStats = useMemo(() => computeStats(chartRows, 'airM3', 'airRp'), [chartRows]);
  const listrikStats = useMemo(() => computeStats(chartRows, 'listrikKwh', 'listrikRp'), [chartRows]);
  const udaraStats = useMemo(() => computeStats(chartRows, 'udaraM3', 'udaraRp'), [chartRows]);

  const monthlyUtilityStats = useMemo(() => {
    const monthKeys = availableMonths.map((m) => m.ym);
    const years = new Set(monthKeys.map((k) => k.split('-')[0]));
    const multiYear = years.size > 1;
    return {
      listrik: buildMonthlyUtilitySeries(allRecords, 'listrikKwh', 'listrikRp', monthKeys, multiYear),
      air: buildMonthlyUtilitySeries(allRecords, 'airM3', 'airRp', monthKeys, multiYear),
      udara: buildMonthlyUtilitySeries(allRecords, 'udaraM3', 'udaraRp', monthKeys, multiYear),
    };
  }, [allRecords, availableMonths]);

  const activePeriodLabel = useMemo(() => {
    if (dateFilterPreset === 'LATEST' && chartRows.length > 0) {
      return `Tanggal ${chartRows[0].displayTanggal}`;
    }
    if (dateFilterPreset === 'LAST7') {
      return '7 Hari Terakhir';
    }
    if (filterStartDate || filterEndDate) {
      if (filterStartDate && filterEndDate && filterStartDate.slice(0, 7) === filterEndDate.slice(0, 7) && filterStartDate.endsWith('-01')) {
        return formatMonthLabel(filterStartDate.slice(0, 7));
      }
      return `${filterStartDate ? formatDisplayDate(filterStartDate) : 'Awal'} s/d ${filterEndDate ? formatDisplayDate(filterEndDate) : 'Akhir'}`;
    }
    if (localMonth === 'ALL') return `Semua Data (${allRecords.length} hari)`;
    if (localMonth) return formatMonthLabel(localMonth);
    return 'Data Utilitas';
  }, [dateFilterPreset, chartRows, filterStartDate, filterEndDate, localMonth, allRecords.length]);

  // Dynamic width when viewing many days so grouped bars stay readable
  const needsScroll = chartRows.length > 35;
  const chartInnerMinWidth = needsScroll ? Math.max(960, chartRows.length * 28) : undefined;

  return (
    <section className="space-y-4">
      {/* Section Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div>
          <h3 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight uppercase flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-sky-50 text-sky-600 border border-sky-100">
              <Droplets className="w-4 h-4" />
            </span>
            <span>Grafik Pemakaian Air, Listrik &amp; Udara (Per Hari)</span>
          </h3>
          <p className="text-xs text-slate-500 mt-1">
            Pemakaian harian beserta biaya langsung dari Google Spreadsheet · Periode:{' '}
            <strong className="text-slate-700">{activePeriodLabel}</strong>
            {lastSyncedAt ? <span className="text-slate-400"> · Update: {lastSyncedAt}</span> : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isGlobalFiltered && availableMonths.length > 0 && (
            <div className="flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={localMonth}
                onChange={(e) => setLocalMonth(e.target.value)}
                aria-label="Pilih Bulan Utilitas"
                className="px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-sky-500"
              >
                {availableMonths.map((m) => (
                  <option key={m.ym} value={m.ym}>
                    {m.label}
                  </option>
                ))}
                <option value="ALL">Semua Bulan ({allRecords.length} hari)</option>
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors"
            title="Ubah urutan tanggal grafik"
          >
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-500" />
            <span>{sortOrder === 'asc' ? '01 → 31' : '31 → 01'}</span>
          </button>
        </div>
      </div>

      {/* 3 Compact Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Air Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs border-l-4 border-l-sky-500">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-700 flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5" />
              Pemakaian Air
            </span>
            <span className="text-[11px] font-mono text-slate-400">{airStats.countWithData} hari</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-xl font-black font-mono text-slate-900 tabular-nums">
              {formatNumber(airStats.totalQty)}{' '}
              <span className="text-xs font-semibold text-slate-500">M³</span>
            </div>
            <div className="text-xs font-bold font-mono text-sky-800 tabular-nums">
              {formatRupiah(airStats.totalRp)}
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              Rata-rata: <strong className="font-mono text-slate-700">{formatNumber(airStats.avgQty)} M³/hr</strong>
            </span>
            <span>
              {airStats.avgUnitRate > 0 ? (
                <strong className="font-mono text-slate-700">{formatRupiah(airStats.avgUnitRate)}/M³</strong>
              ) : (
                '-'
              )}
            </span>
          </div>
        </div>

        {/* Listrik Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs border-l-4 border-l-amber-500">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5" />
              Pemakaian Listrik
            </span>
            <span className="text-[11px] font-mono text-slate-400">{listrikStats.countWithData} hari</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-xl font-black font-mono text-slate-900 tabular-nums">
              {formatNumber(listrikStats.totalQty)}{' '}
              <span className="text-xs font-semibold text-slate-500">kWh</span>
            </div>
            <div className="text-xs font-bold font-mono text-amber-800 tabular-nums">
              {formatRupiah(listrikStats.totalRp)}
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            <span>
              Rata-rata: <strong className="font-mono text-slate-700">{formatNumber(listrikStats.avgQty)} kWh/hr</strong>
            </span>
            <span>
              {listrikStats.avgUnitRate > 0 ? (
                <strong className="font-mono text-slate-700">{formatRupiah(listrikStats.avgUnitRate)}/kWh</strong>
              ) : (
                '-'
              )}
            </span>
          </div>
        </div>

        {/* Udara / Angin Summary */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs border-l-4 border-l-teal-500">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-700 flex items-center gap-1.5">
              <Wind className="w-3.5 h-3.5" />
              Pemakaian Udara / Angin
            </span>
            <span className="text-[11px] font-mono text-slate-400">{udaraStats.countWithData} hari</span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-xl font-black font-mono text-slate-900 tabular-nums">
              {formatNumber(udaraStats.totalQty)}{' '}
              <span className="text-xs font-semibold text-slate-500">M³</span>
            </div>
            <div className="text-xs font-bold font-mono text-teal-800 tabular-nums">
              {formatRupiah(udaraStats.totalRp)}
            </div>
          </div>
          <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
            {udaraStats.countWithData > 0 ? (
              <>
                <span>
                  Rata-rata: <strong className="font-mono text-slate-700">{formatNumber(udaraStats.avgQty)} M³/hr</strong>
                </span>
                <span>
                  {udaraStats.avgUnitRate > 0 ? (
                    <strong className="font-mono text-slate-700">{formatRupiah(udaraStats.avgUnitRate)}/M³</strong>
                  ) : (
                    'Harga belum diisi'
                  )}
                </span>
              </>
            ) : (
              <span className="text-slate-400">Menunggu input kolom PEMAKAIAN ANGIN (M3)</span>
            )}
          </div>
        </div>
      </div>

      {/* CHART 1: AIR (M3) & HARGA (RP) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-500" />
              <span>1. Pemakaian Air (M³) &amp; Harga (Rp) — Per Hari</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbandingan volume pemakaian air (batang biru muda) dan biaya harian (batang biru tua)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            {airStats.highest && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-100 font-semibold">
                <TrendingUp className="w-3 h-3" />
                Tertinggi: {airStats.highest.displayTanggal} · {formatNumber(airStats.highest.qty)} M³ ({formatRupiah(airStats.highest.rp)})
              </span>
            )}
            {airStats.lowest && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold">
                <TrendingDown className="w-3 h-3" />
                Terendah: {airStats.lowest.displayTanggal} · {formatNumber(airStats.lowest.qty)} M³ ({formatRupiah(airStats.lowest.rp)})
              </span>
            )}
          </div>
        </div>

        {airStats.countWithData === 0 ? (
          <div className="h-64 flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 px-4 text-center">
            Belum ada data pemakaian air pada periode {activePeriodLabel}. Grafik akan otomatis terisi dari Google Spreadsheet.
          </div>
        ) : (
          <div className={needsScroll ? 'overflow-x-auto pb-2' : ''}>
            <div className="h-80" style={chartInnerMinWidth ? { minWidth: `${chartInnerMinWidth}px` } : undefined}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows} margin={{ top: 10, right: 20, left: 6, bottom: 10 }} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    interval={needsScroll ? 2 : 0}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="qty"
                    tick={{ fontSize: 10, fill: '#0284c7' }}
                    tickFormatter={(v) => formatCompactQty(Number(v) || 0)}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <YAxis
                    yAxisId="rp"
                    orientation="right"
                    tick={{ fontSize: 10, fill: '#1e293b' }}
                    tickFormatter={(v) => formatCompactRp(Number(v) || 0)}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    content={
                      <UtilityBarTooltip
                        unit="M³"
                        qtyLabel="Pemakaian Air"
                        priceLabel="Harga Air"
                        qtyKey="airM3"
                        priceKey="airRp"
                        accentColor="#0ea5e9"
                      />
                    }
                    cursor={{ fill: 'rgba(14, 165, 233, 0.08)' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="qty"
                    dataKey="airM3"
                    name="Pemakaian Air (M³)"
                    fill="#0ea5e9"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                  <Bar
                    yAxisId="rp"
                    dataKey="airRp"
                    name="Harga Pemakaian Air (Rp)"
                    fill="#1e293b"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* CHART 2: LISTRIK (KWH) & HARGA (RP) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <Zap className="w-4 h-4 text-amber-500" />
              <span>2. Pemakaian Listrik (kWh) &amp; Harga (Rp) — Per Hari</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbandingan konsumsi energi listrik (batang kuning) dan biaya harian (batang gelap)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
            {listrikStats.highest && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-100 font-semibold">
                <TrendingUp className="w-3 h-3" />
                Tertinggi: {listrikStats.highest.displayTanggal} · {formatNumber(listrikStats.highest.qty)} kWh ({formatRupiah(listrikStats.highest.rp)})
              </span>
            )}
            {listrikStats.lowest && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold">
                <TrendingDown className="w-3 h-3" />
                Terendah: {listrikStats.lowest.displayTanggal} · {formatNumber(listrikStats.lowest.qty)} kWh ({formatRupiah(listrikStats.lowest.rp)})
              </span>
            )}
          </div>
        </div>

        {listrikStats.countWithData === 0 ? (
          <div className="h-64 flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 px-4 text-center">
            Belum ada data pemakaian listrik pada periode {activePeriodLabel}. Grafik akan otomatis terisi dari Google Spreadsheet.
          </div>
        ) : (
          <div className={needsScroll ? 'overflow-x-auto pb-2' : ''}>
            <div className="h-80" style={chartInnerMinWidth ? { minWidth: `${chartInnerMinWidth}px` } : undefined}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows} margin={{ top: 10, right: 20, left: 6, bottom: 10 }} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    interval={needsScroll ? 2 : 0}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="qty"
                    tick={{ fontSize: 10, fill: '#b45309' }}
                    tickFormatter={(v) => formatCompactQty(Number(v) || 0)}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <YAxis
                    yAxisId="rp"
                    orientation="right"
                    tick={{ fontSize: 10, fill: '#1e293b' }}
                    tickFormatter={(v) => formatCompactRp(Number(v) || 0)}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    content={
                      <UtilityBarTooltip
                        unit="kWh"
                        qtyLabel="Pemakaian Listrik"
                        priceLabel="Harga Listrik"
                        qtyKey="listrikKwh"
                        priceKey="listrikRp"
                        accentColor="#f59e0b"
                      />
                    }
                    cursor={{ fill: 'rgba(245, 158, 11, 0.08)' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="qty"
                    dataKey="listrikKwh"
                    name="Pemakaian Listrik (kWh)"
                    fill="#f59e0b"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                  <Bar
                    yAxisId="rp"
                    dataKey="listrikRp"
                    name="Harga Pemakaian Listrik (Rp)"
                    fill="#1e293b"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* CHART 3: UDARA / ANGIN (M3) & HARGA (RP) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h4 className="text-sm font-extrabold text-slate-900 uppercase tracking-tight flex items-center gap-2">
              <Wind className="w-4 h-4 text-teal-600" />
              <span>3. Pemakaian Udara / Angin (M³) &amp; Harga (Rp) — Per Hari</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Tersinkronisasi otomatis dengan kolom <strong className="text-slate-700">PEMAKAIAN ANGIN (M3)</strong> dan harga udara di Google Spreadsheet
            </p>
          </div>
          {udaraStats.countWithData > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
              {udaraStats.highest && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-50 text-rose-700 border border-rose-100 font-semibold">
                  <TrendingUp className="w-3 h-3" />
                  Tertinggi: {udaraStats.highest.displayTanggal} · {formatNumber(udaraStats.highest.qty)} M³ ({formatRupiah(udaraStats.highest.rp)})
                </span>
              )}
              {udaraStats.lowest && (
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-100 font-semibold">
                  <TrendingDown className="w-3 h-3" />
                  Terendah: {udaraStats.lowest.displayTanggal} · {formatNumber(udaraStats.lowest.qty)} M³ ({formatRupiah(udaraStats.lowest.rp)})
                </span>
              )}
            </div>
          )}
        </div>

        {udaraStats.countWithData === 0 ? (
          <div className="h-52 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-teal-200 bg-teal-50/40 px-6 text-center">
            <Wind className="w-7 h-7 text-teal-500" />
            <div className="text-xs font-bold text-slate-800">
              Kolom PEMAKAIAN ANGIN (M3) pada Spreadsheet belum memiliki angka terisi
            </div>
            <p className="text-[11px] text-slate-500 max-w-md">
              Begitu nilai pemakaian angin/udara (M³) — dan opsional kolom <strong>HARGA PEMAKAIAN ANGIN (RP)</strong> — diisi di Google Spreadsheet, grafik batang ini akan muncul otomatis secara real-time.
            </p>
          </div>
        ) : (
          <div className={needsScroll ? 'overflow-x-auto pb-2' : ''}>
            <div className="h-80" style={chartInnerMinWidth ? { minWidth: `${chartInnerMinWidth}px` } : undefined}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartRows} margin={{ top: 10, right: 20, left: 6, bottom: 10 }} barGap={2}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    interval={needsScroll ? 2 : 0}
                    axisLine={{ stroke: '#cbd5e1' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="qty"
                    tick={{ fontSize: 10, fill: '#0f766e' }}
                    tickFormatter={(v) => formatCompactQty(Number(v) || 0)}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <YAxis
                    yAxisId="rp"
                    orientation="right"
                    tick={{ fontSize: 10, fill: '#1e293b' }}
                    tickFormatter={(v) => formatCompactRp(Number(v) || 0)}
                    axisLine={false}
                    tickLine={false}
                    width={62}
                  />
                  <Tooltip
                    content={
                      <UtilityBarTooltip
                        unit="M³"
                        qtyLabel="Pemakaian Udara"
                        priceLabel="Harga Udara"
                        qtyKey="udaraM3"
                        priceKey="udaraRp"
                        accentColor="#14b8a6"
                      />
                    }
                    cursor={{ fill: 'rgba(20, 184, 166, 0.08)' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="qty"
                    dataKey="udaraM3"
                    name="Pemakaian Udara / Angin (M³)"
                    fill="#14b8a6"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                  <Bar
                    yAxisId="rp"
                    dataKey="udaraRp"
                    name="Harga Pemakaian Udara (Rp)"
                    fill="#1e293b"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={22}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </div>

      {/* MONTHLY AVERAGE BAR & LINE CHARTS: 1. LISTRIK, 2. AIR, 3. UDARA */}
      <div className="space-y-3 pt-2">
        <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 tracking-tight uppercase flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-900 text-white">
                <BarChart3 className="w-4 h-4" />
              </span>
              <span>Grafik Batang &amp; Garis Rata-Rata Pemakaian Per Bulan</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Rata-rata pemakaian harian tiap bulan untuk <strong>1. Listrik</strong>, <strong>2. Air</strong>, dan <strong>3. Udara</strong> beserta tren garis bulanan
            </p>
          </div>
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setMonthlyLineMode('qty')}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                monthlyLineMode === 'qty'
                  ? 'bg-white text-slate-900 font-bold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Garis: Pemakaian
            </button>
            <button
              type="button"
              onClick={() => setMonthlyLineMode('rp')}
              className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                monthlyLineMode === 'rp'
                  ? 'bg-white text-slate-900 font-bold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Garis: Harga (Rp)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Card 1: 1. LISTRIK */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-amber-500" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    1. Rata-Rata Listrik / Bulan
                  </h4>
                </div>
                <span className="text-[10px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded">
                  kWh / hari
                </span>
              </div>
            </div>

            {!monthlyUtilityStats.listrik.hasData ? (
              <div className="h-60 flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 px-4 text-center">
                Belum ada data pemakaian listrik bulanan.
              </div>
            ) : (
              <div className="h-60 min-h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyUtilityStats.listrik.list} margin={{ top: 10, right: monthlyLineMode === 'rp' ? 8 : 6, left: -6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="shortMonth" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} interval={0} />
                    <YAxis
                      yAxisId="qty"
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => formatCompactQty(Number(v) || 0)}
                      domain={[0, 'auto']}
                      width={42}
                    />
                    {monthlyLineMode === 'rp' && (
                      <YAxis
                        yAxisId="rp"
                        orientation="right"
                        tick={{ fontSize: 9, fill: '#334155' }}
                        tickFormatter={(v) => formatCompactRp(Number(v) || 0)}
                        domain={[0, 'auto']}
                        width={46}
                      />
                    )}
                    <Tooltip
                      content={
                        <MonthlyUtilityTooltip
                          unit="kWh"
                          barLabel="Avg Listrik"
                          lineMode={monthlyLineMode}
                          barColor="#f59e0b"
                        />
                      }
                    />
                    <ReferenceLine
                      yAxisId="qty"
                      y={monthlyUtilityStats.listrik.overallAvgQty}
                      stroke="#94a3b8"
                      strokeDasharray="4 4"
                    />
                    <Bar
                      yAxisId="qty"
                      dataKey="avgQty"
                      name="Rata-Rata Listrik (kWh/hr)"
                      radius={[4, 4, 0, 0]}
                    >
                      {monthlyUtilityStats.listrik.list.map((entry, idx) => (
                        <Cell
                          key={`avg-listrik-${idx}`}
                          fill={
                            entry.avgQty === monthlyUtilityStats.listrik.highest?.avgQty && entry.avgQty > 0
                              ? '#b45309'
                              : entry.avgQty === monthlyUtilityStats.listrik.lowest?.avgQty && entry.avgQty > 0
                              ? '#fcd34d'
                              : '#f59e0b'
                          }
                        />
                      ))}
                    </Bar>
                    <Line
                      yAxisId={monthlyLineMode === 'rp' ? 'rp' : 'qty'}
                      type="monotone"
                      dataKey={monthlyLineMode === 'rp' ? 'avgRp' : 'avgQty'}
                      name={monthlyLineMode === 'rp' ? 'Avg Harga (Rp/hr)' : 'Garis Tren (kWh/hr)'}
                      stroke="#0f172a"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#0f172a', stroke: '#ffffff', strokeWidth: 1.2 }}
                      activeDot={{ r: 5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-slate-100 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] space-y-1.5 font-mono">
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-rose-50 border border-rose-200 text-rose-950">
                <span className="font-bold flex items-center gap-1">
                  <span>🔺 TERTINGGI:</span>
                  <strong className="text-rose-900">{monthlyUtilityStats.listrik.highest?.monthLabel || '-'}</strong>
                </span>
                <span className="font-extrabold text-rose-700">
                  {monthlyUtilityStats.listrik.highest ? `${formatNumber(monthlyUtilityStats.listrik.highest.avgQty)} kWh/hr` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-950">
                <span className="font-bold flex items-center gap-1">
                  <span>🔻 TERENDAH:</span>
                  <strong className="text-emerald-900">{monthlyUtilityStats.listrik.lowest?.monthLabel || '-'}</strong>
                </span>
                <span className="font-extrabold text-emerald-700">
                  {monthlyUtilityStats.listrik.lowest ? `${formatNumber(monthlyUtilityStats.listrik.lowest.avgQty)} kWh/hr` : '-'}
                </span>
              </div>
            </div>
          </div>

          {/* Card 2: 2. AIR */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Droplets className="w-4 h-4 text-sky-500" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    2. Rata-Rata Air / Bulan
                  </h4>
                </div>
                <span className="text-[10px] font-bold text-sky-800 bg-sky-50 border border-sky-200 px-1.5 py-0.5 rounded">
                  M³ / hari
                </span>
              </div>
            </div>

            {!monthlyUtilityStats.air.hasData ? (
              <div className="h-60 flex items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50 text-xs text-slate-500 px-4 text-center">
                Belum ada data pemakaian air bulanan.
              </div>
            ) : (
              <div className="h-60 min-h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyUtilityStats.air.list} margin={{ top: 10, right: monthlyLineMode === 'rp' ? 8 : 6, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="shortMonth" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} interval={0} />
                    <YAxis
                      yAxisId="qty"
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => formatCompactQty(Number(v) || 0)}
                      domain={[0, 'auto']}
                      width={38}
                    />
                    {monthlyLineMode === 'rp' && (
                      <YAxis
                        yAxisId="rp"
                        orientation="right"
                        tick={{ fontSize: 9, fill: '#334155' }}
                        tickFormatter={(v) => formatCompactRp(Number(v) || 0)}
                        domain={[0, 'auto']}
                        width={46}
                      />
                    )}
                    <Tooltip
                      content={
                        <MonthlyUtilityTooltip
                          unit="M³"
                          barLabel="Avg Air"
                          lineMode={monthlyLineMode}
                          barColor="#0ea5e9"
                        />
                      }
                    />
                    <ReferenceLine
                      yAxisId="qty"
                      y={monthlyUtilityStats.air.overallAvgQty}
                      stroke="#94a3b8"
                      strokeDasharray="4 4"
                    />
                    <Bar
                      yAxisId="qty"
                      dataKey="avgQty"
                      name="Rata-Rata Air (M³/hr)"
                      radius={[4, 4, 0, 0]}
                    >
                      {monthlyUtilityStats.air.list.map((entry, idx) => (
                        <Cell
                          key={`avg-air-${idx}`}
                          fill={
                            entry.avgQty === monthlyUtilityStats.air.highest?.avgQty && entry.avgQty > 0
                              ? '#0369a1'
                              : entry.avgQty === monthlyUtilityStats.air.lowest?.avgQty && entry.avgQty > 0
                              ? '#7dd3fc'
                              : '#0ea5e9'
                          }
                        />
                      ))}
                    </Bar>
                    <Line
                      yAxisId={monthlyLineMode === 'rp' ? 'rp' : 'qty'}
                      type="monotone"
                      dataKey={monthlyLineMode === 'rp' ? 'avgRp' : 'avgQty'}
                      name={monthlyLineMode === 'rp' ? 'Avg Harga (Rp/hr)' : 'Garis Tren (M³/hr)'}
                      stroke="#0f172a"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#0f172a', stroke: '#ffffff', strokeWidth: 1.2 }}
                      activeDot={{ r: 5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-slate-100 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] space-y-1.5 font-mono">
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-rose-50 border border-rose-200 text-rose-950">
                <span className="font-bold flex items-center gap-1">
                  <span>🔺 TERTINGGI:</span>
                  <strong className="text-rose-900">{monthlyUtilityStats.air.highest?.monthLabel || '-'}</strong>
                </span>
                <span className="font-extrabold text-rose-700">
                  {monthlyUtilityStats.air.highest ? `${formatNumber(monthlyUtilityStats.air.highest.avgQty)} M³/hr` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-950">
                <span className="font-bold flex items-center gap-1">
                  <span>🔻 TERENDAH:</span>
                  <strong className="text-emerald-900">{monthlyUtilityStats.air.lowest?.monthLabel || '-'}</strong>
                </span>
                <span className="font-extrabold text-emerald-700">
                  {monthlyUtilityStats.air.lowest ? `${formatNumber(monthlyUtilityStats.air.lowest.avgQty)} M³/hr` : '-'}
                </span>
              </div>
            </div>
          </div>

          {/* Card 3: 3. UDARA */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between mb-2 border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Wind className="w-4 h-4 text-teal-600" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    3. Rata-Rata Udara / Bulan
                  </h4>
                </div>
                <span className="text-[10px] font-bold text-teal-800 bg-teal-50 border border-teal-200 px-1.5 py-0.5 rounded">
                  M³ / hari
                </span>
              </div>
            </div>

            {!monthlyUtilityStats.udara.hasData ? (
              <div className="h-60 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-teal-200 bg-teal-50/40 px-4 text-center">
                <Wind className="w-6 h-6 text-teal-500" />
                <div className="text-xs font-bold text-slate-800">Data Udara / Angin Belum Terisi</div>
                <p className="text-[11px] text-slate-500">
                  Grafik batang &amp; garis bulanan akan tampil otomatis begitu kolom <strong>PEMAKAIAN ANGIN (M3)</strong> diisi di Google Spreadsheet.
                </p>
              </div>
            ) : (
              <div className="h-60 min-h-[240px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={monthlyUtilityStats.udara.list} margin={{ top: 10, right: monthlyLineMode === 'rp' ? 8 : 6, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                    <XAxis dataKey="shortMonth" tick={{ fontSize: 10, fill: '#475569', fontWeight: 600 }} interval={0} />
                    <YAxis
                      yAxisId="qty"
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      tickFormatter={(v) => formatCompactQty(Number(v) || 0)}
                      domain={[0, 'auto']}
                      width={38}
                    />
                    {monthlyLineMode === 'rp' && (
                      <YAxis
                        yAxisId="rp"
                        orientation="right"
                        tick={{ fontSize: 9, fill: '#334155' }}
                        tickFormatter={(v) => formatCompactRp(Number(v) || 0)}
                        domain={[0, 'auto']}
                        width={46}
                      />
                    )}
                    <Tooltip
                      content={
                        <MonthlyUtilityTooltip
                          unit="M³"
                          barLabel="Avg Udara"
                          lineMode={monthlyLineMode}
                          barColor="#14b8a6"
                        />
                      }
                    />
                    <ReferenceLine
                      yAxisId="qty"
                      y={monthlyUtilityStats.udara.overallAvgQty}
                      stroke="#94a3b8"
                      strokeDasharray="4 4"
                    />
                    <Bar
                      yAxisId="qty"
                      dataKey="avgQty"
                      name="Rata-Rata Udara (M³/hr)"
                      radius={[4, 4, 0, 0]}
                    >
                      {monthlyUtilityStats.udara.list.map((entry, idx) => (
                        <Cell
                          key={`avg-udara-${idx}`}
                          fill={
                            entry.avgQty === monthlyUtilityStats.udara.highest?.avgQty && entry.avgQty > 0
                              ? '#0f766e'
                              : entry.avgQty === monthlyUtilityStats.udara.lowest?.avgQty && entry.avgQty > 0
                              ? '#5eead4'
                              : '#14b8a6'
                          }
                        />
                      ))}
                    </Bar>
                    <Line
                      yAxisId={monthlyLineMode === 'rp' ? 'rp' : 'qty'}
                      type="monotone"
                      dataKey={monthlyLineMode === 'rp' ? 'avgRp' : 'avgQty'}
                      name={monthlyLineMode === 'rp' ? 'Avg Harga (Rp/hr)' : 'Garis Tren (M³/hr)'}
                      stroke="#0f172a"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#0f172a', stroke: '#ffffff', strokeWidth: 1.2 }}
                      activeDot={{ r: 5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="mt-3 pt-2.5 border-t border-slate-100 p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11px] space-y-1.5 font-mono">
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-rose-50 border border-rose-200 text-rose-950">
                <span className="font-bold flex items-center gap-1">
                  <span>🔺 TERTINGGI:</span>
                  <strong className="text-rose-900">{monthlyUtilityStats.udara.highest?.monthLabel || '-'}</strong>
                </span>
                <span className="font-extrabold text-rose-700">
                  {monthlyUtilityStats.udara.highest ? `${formatNumber(monthlyUtilityStats.udara.highest.avgQty)} M³/hr` : '-'}
                </span>
              </div>
              <div className="flex items-center justify-between px-2.5 py-1 rounded bg-emerald-50 border border-emerald-200 text-emerald-950">
                <span className="font-bold flex items-center gap-1">
                  <span>🔻 TERENDAH:</span>
                  <strong className="text-emerald-900">{monthlyUtilityStats.udara.lowest?.monthLabel || '-'}</strong>
                </span>
                <span className="font-extrabold text-emerald-700">
                  {monthlyUtilityStats.udara.lowest ? `${formatNumber(monthlyUtilityStats.udara.lowest.avgQty)} M³/hr` : '-'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
