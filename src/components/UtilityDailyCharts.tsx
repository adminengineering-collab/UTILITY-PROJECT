import React, { useMemo, useState, useEffect } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Droplets, Zap, Wind, ArrowUpDown, Calendar, TrendingUp, TrendingDown } from 'lucide-react';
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

const formatMonthLabel = (ym: string) => {
  const [year, month] = ym.split('-');
  if (year && month && MONTH_NAMES[month]) {
    return `${MONTH_NAMES[month]} ${year}`;
  }
  return ym;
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
    </section>
  );
};
