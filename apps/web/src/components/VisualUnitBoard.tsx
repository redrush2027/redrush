'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import {
  Tent,
  Home,
  BedDouble,
  Users,
  Sparkles,
  CalendarCheck,
  X,
  CheckCircle2,
  Clock,
  ShieldAlert,
} from 'lucide-react';

const STATUS_META: Record<
  string,
  { label: string; dot: string; card: string; badge: string; text: string }
> = {
  available: {
    label: 'Available',
    dot: 'bg-emerald-500',
    card: 'bg-emerald-50/80 border-emerald-400 hover:border-emerald-600 text-emerald-950',
    badge: 'bg-emerald-600 text-white',
    text: 'text-emerald-700',
  },
  occupied: {
    label: 'Occupied',
    dot: 'bg-blue-600',
    card: 'bg-blue-50/90 border-blue-400 hover:border-blue-600 text-blue-950',
    badge: 'bg-blue-600 text-white',
    text: 'text-blue-700',
  },
  checking_out: {
    label: 'Checkout Today',
    dot: 'bg-amber-500',
    card: 'bg-amber-50/90 border-amber-400 hover:border-amber-600 text-amber-950',
    badge: 'bg-amber-500 text-white',
    text: 'text-amber-700',
  },
  advance_booked: {
    label: 'Advance / Online',
    dot: 'bg-indigo-600',
    card: 'bg-indigo-50/90 border-indigo-400 hover:border-indigo-600 text-indigo-950',
    badge: 'bg-indigo-600 text-white',
    text: 'text-indigo-700',
  },
  on_hold: {
    label: 'On Hold / Dirty',
    dot: 'bg-rose-600',
    card: 'bg-rose-50/90 border-rose-400 hover:border-rose-600 text-rose-950',
    badge: 'bg-rose-600 text-white',
    text: 'text-rose-700',
  },
  blocked: {
    label: 'Blocked / N/A',
    dot: 'bg-slate-400',
    card: 'bg-slate-100 border-slate-300 text-slate-500',
    badge: 'bg-slate-500 text-white',
    text: 'text-slate-600',
  },
};

export function VisualUnitBoard() {
  const { selectedPropertyId, hasPermission } = useAuth();
  const qc = useQueryClient();

  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [selectedTile, setSelectedTile] = useState<any>(null);
  const [toast, setToast] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['visual-board', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/visual-board?propertyId=${selectedPropertyId}`),
    refetchInterval: 15_000,
  });

  const markCleanMut = useMutation({
    mutationFn: (roomId: string) =>
      apiFetch(`/pms/rooms/${roomId}`, {
        method: 'PATCH',
        body: { housekeepingStatus: 'clean', operationalStatus: 'available' },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['visual-board'] });
      setToast('Unit marked Clean & Available!');
      setSelectedTile(null);
    },
  });

  const filteredTiles = useMemo(() => {
    return (data?.tiles || []).filter((t: any) => {
      if (statusFilter !== 'all' && t.visualStatus !== statusFilter) return false;
      if (typeFilter === 'tents' && t.accommodationType !== 'tent') return false;
      if (typeFilter === 'rooms' && t.accommodationType === 'tent') return false;
      if (typeFilter === 'family' && t.adultCapacity + t.childCapacity < 4 && t.tentStyle !== 'family')
        return false;
      if (typeFilter === 'single' && t.adultCapacity > 2 && t.tentStyle !== 'single') return false;
      return true;
    });
  }, [data?.tiles, statusFilter, typeFilter]);

  const groupedByZone = useMemo(() => {
    const map: Record<string, any[]> = {};
    for (const t of filteredTiles) {
      const key = `${t.propertyName} — ${t.zoneName}`;
      if (!map[key]) map[key] = [];
      map[key].push(t);
    }
    return map;
  }, [filteredTiles]);

  const counts = data?.counts || {};

  return (
    <div className="space-y-4">
      {toast && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {toast}
        </div>
      )}

      {/* Property & Inventory Composition Bar */}
      <div className="bg-[#050A32] text-white rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
            Live Inventory Breakdown (Synced from PostgreSQL)
          </div>
          <div className="text-sm sm:text-base font-bold">
            {(data?.tiles || []).filter((t: any) => t.accommodationType !== 'tent').length} Cottages, Villas &amp; Rooms ·{' '}
            {(data?.tiles || []).filter((t: any) => t.accommodationType === 'tent').length} Tents &amp; Glamping Units
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {hasPermission('pms:view') && (
            <Link
              href="/tents"
              className="px-3.5 py-2 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-bold"
            >
              + Add Units / Excel Import
            </Link>
          )}
          <Link
            href="/rooms"
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold"
          >
            {hasPermission('pms:view') ? 'Manage Rooms & Rates' : 'Housekeeping Tasks'}
          </Link>
        </div>
      </div>

      {/* Color-Coded Interactive Legend (Seat-Map Style, Mobile Swipeable) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          <button
            onClick={() => setStatusFilter('all')}
            className={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold border transition ${
              statusFilter === 'all'
                ? 'bg-[#050A32] text-white border-[#050A32]'
                : 'bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            All ({counts.total ?? 0})
          </button>
          {Object.entries(STATUS_META).map(([key, meta]) => (
            <button
              key={key}
              onClick={() => setStatusFilter(statusFilter === key ? 'all' : key)}
              className={`shrink-0 inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold border transition ${
                statusFilter === key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className={`w-2.5 h-2.5 rounded-full ${meta.dot}`} />
              <span>{meta.label}</span>
              <span className="font-mono opacity-80">({counts[key] ?? 0})</span>
            </button>
          ))}
        </div>

        {/* Accommodation & Capacity Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2 border-t border-slate-100">
          {[
            { id: 'all', label: 'All Types' },
            { id: 'tents', label: 'Tents & Glamping' },
            { id: 'rooms', label: 'Cottages, Villas & Cabanas' },
            { id: 'family', label: 'Family (4+ Capacity)' },
            { id: 'single', label: 'Single / Couple' },
          ].map((f) => (
            <button
              key={f.id}
              onClick={() => setTypeFilter(f.id)}
              className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                typeFilter === f.id
                  ? 'bg-[#F00018] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Visual Seat-Map Blocks Grouped by Zone */}
      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          Loading live property &amp; tent status board...
        </div>
      ) : Object.keys(groupedByZone).length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center text-sm text-slate-500">
          No units match the selected filters.
        </div>
      ) : (
        <div className="space-y-5">
          {Object.entries(groupedByZone).map(([zoneTitle, tiles]) => (
            <div key={zoneTitle} className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h2 className="font-bold text-sm sm:text-base text-[#050A32]">{zoneTitle}</h2>
                <span className="text-xs font-mono text-slate-500">
                  {tiles.filter((t) => t.visualStatus === 'available').length} free / {tiles.length}
                </span>
              </div>

              {/* Seat-Map Responsive Grid: 2 cols on small phone, 3 on big phone/tablet, 4-5 on desktop */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {tiles.map((tile: any) => {
                  const meta = STATUS_META[tile.visualStatus] || STATUS_META.available;
                  const UnitIcon =
                    tile.accommodationType === 'tent'
                      ? Tent
                      : tile.accommodationType === 'villa' || tile.accommodationType === 'cottage'
                      ? Home
                      : BedDouble;

                  return (
                    <div key={tile.id} className="relative group">
                      <button
                        type="button"
                        onClick={() => setSelectedTile(tile)}
                        className={`w-full text-left rounded-2xl border-2 p-3 sm:p-3.5 transition-all active:scale-[0.98] shadow-2xs flex flex-col justify-between min-h-[124px] ${meta.card}`}
                      >
                        <div className="flex items-start justify-between gap-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <UnitIcon className="w-4 h-4 shrink-0" />
                            <span className="font-mono font-bold text-sm truncate">{tile.roomNumber}</span>
                          </div>
                          <span className={`w-2.5 h-2.5 rounded-full shrink-0 mt-1 ${meta.dot}`} />
                        </div>

                        <div className="my-1.5">
                          <div className="text-xs font-semibold truncate">
                            {tile.internalCategoryName || tile.categoryName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            <span className="inline-flex items-center gap-0.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-white/80 text-slate-800">
                              <Users className="w-2.5 h-2.5" /> {tile.adultCapacity}A
                              {tile.childCapacity > 0 ? `+${tile.childCapacity}K` : ''}
                            </span>
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/60 capitalize">
                              {tile.tentStyle}
                            </span>
                            {tile.isTemporaryEventTent && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#F00018] text-white">
                                Event
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between text-[11px] pt-1.5 border-t border-black/10">
                          <span className="font-semibold truncate max-w-[90px]">
                            {tile.activeBooking ? tile.activeBooking.guestName.split(' ')[0] : meta.label}
                          </span>
                          <span className="font-mono font-bold">
                            {formatINR(tile.basePrice).replace('.00', '')}
                          </span>
                        </div>
                      </button>

                      {/* Desktop Rich Hover Tooltip */}
                      <div className="hidden lg:group-hover:block absolute left-1/2 -translate-x-1/2 bottom-full mb-2 w-64 bg-[#050A32] text-white rounded-xl p-3.5 shadow-2xl z-40 pointer-events-none text-xs space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-cyan-300">{tile.roomNumber}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badge}`}>
                            {meta.label}
                          </span>
                        </div>
                        <div className="font-semibold">
                          {tile.categoryName}
                          {tile.internalCategoryName && tile.internalCategoryName !== tile.categoryName
                            ? ` (${tile.internalCategoryName})`
                            : ''}
                        </div>
                        <div className="text-slate-300">
                          Capacity: {tile.adultCapacity} Adults, {tile.childCapacity} Kids ·{' '}
                          {tile.pricingMode === 'per_person' ? 'Per Person' : 'Per Unit'}
                        </div>
                        <div className="text-slate-300 capitalize">
                          Housekeeping: {tile.housekeepingStatus.replace(/_/g, ' ')}
                        </div>
                        {tile.activeBooking && (
                          <div className="pt-1.5 border-t border-white/15 space-y-0.5">
                            <div className="font-semibold text-white">{tile.activeBooking.guestName}</div>
                            <div className="font-mono text-[11px] text-slate-300">
                              {tile.activeBooking.checkInDate} → {tile.activeBooking.checkOutDate}
                            </div>
                            <div className="text-amber-300 font-mono">
                              Due: {formatINR(tile.activeBooking.balanceDue)}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Native Mobile Bottom-Sheet / Desktop Detail Modal on Tap */}
      {selectedTile && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4 shadow-2xl">
            <div className="w-12 h-1.5 bg-slate-200 rounded-full mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-lg text-[#050A32]">{selectedTile.roomNumber}</span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      (STATUS_META[selectedTile.visualStatus] || STATUS_META.available).badge
                    }`}
                  >
                    {(STATUS_META[selectedTile.visualStatus] || STATUS_META.available).label}
                  </span>
                </div>
                <h3 className="font-bold text-slate-900">{selectedTile.name}</h3>
                <p className="text-xs text-slate-500">
                  {selectedTile.categoryName} · {selectedTile.zoneName}
                </p>
              </div>
              <button
                onClick={() => setSelectedTile(null)}
                className="p-2 rounded-full bg-slate-100 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Capacity &amp; Style</div>
                <div className="font-bold text-slate-900 mt-0.5 capitalize">
                  {selectedTile.adultCapacity} Adults, {selectedTile.childCapacity} Kids ({selectedTile.tentStyle})
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-slate-500">Tariff</div>
                <div className="font-bold font-mono text-[#050A32] mt-0.5">
                  {formatINR(selectedTile.basePrice)} / {selectedTile.pricingMode === 'per_person' ? 'person' : 'night'}
                </div>
              </div>
            </div>

            {selectedTile.weatherHoldReason && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0" /> Weather Hold: {selectedTile.weatherHoldReason}
              </div>
            )}

            {selectedTile.activeBooking ? (
              <div className="p-4 rounded-xl bg-blue-50/70 border border-blue-200 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-blue-950">{selectedTile.activeBooking.guestName}</span>
                  <span className="font-mono text-blue-700">{selectedTile.activeBooking.bookingReference}</span>
                </div>
                <div className="text-blue-800 flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" /> {selectedTile.activeBooking.checkInDate} →{' '}
                  {selectedTile.activeBooking.checkOutDate}
                </div>
                <div className="font-mono font-bold text-[#F00018]">
                  Balance Due: {formatINR(selectedTile.activeBooking.balanceDue)}
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-500 capitalize">
                Housekeeping status: <strong>{selectedTile.housekeepingStatus.replace(/_/g, ' ')}</strong>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              {selectedTile.visualStatus === 'available' && (
                <Link
                  href="/reservations"
                  className="col-span-2 flex items-center justify-center gap-2 py-3 rounded-xl bg-[#F00018] text-white text-sm font-bold"
                >
                  <CalendarCheck className="w-4 h-4" /> Book This Unit Now
                </Link>
              )}
              {selectedTile.housekeepingStatus !== 'clean' && selectedTile.housekeepingStatus !== 'inspected' && (
                <button
                  onClick={() => markCleanMut.mutate(selectedTile.id)}
                  className="flex items-center justify-center gap-1.5 py-3 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                >
                  <Sparkles className="w-4 h-4" /> Mark Clean
                </button>
              )}
              <Link
                href="/front-desk"
                className="flex items-center justify-center gap-1.5 py-3 rounded-xl bg-[#050A32] text-white text-xs font-bold"
              >
                Open Front Desk
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
