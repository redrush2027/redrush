'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { ChefHat, Clock, Volume2, VolumeX, CheckCircle2, Flame, Ban, History } from 'lucide-react';

const NEXT_STAGE: Record<string, { status: string; label: string }> = {
  new: { status: 'accepted', label: 'Accept Order' },
  accepted: { status: 'preparing', label: 'Start Preparing' },
  preparing: { status: 'ready', label: 'Mark Ready' },
  ready: { status: 'served', label: 'Mark Served' },
};

function playNewKotChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Browser autoplay policy may block until user interacts
  }
}

export default function KitchenDisplayPage() {
  const { selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [includeServed, setIncludeServed] = useState(false);
  const [selectedStation, setSelectedStation] = useState('all');
  const [now, setNow] = useState(Date.now());
  const seenKotIdsRef = useRef<Set<string>>(new Set());
  const initialLoadRef = useRef(true);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const { data } = useQuery({
    queryKey: ['kot-orders', selectedPropertyId, includeServed],
    queryFn: () => apiFetch(`/kot?propertyId=${selectedPropertyId}&includeServed=${includeServed}`),
    refetchInterval: 6000,
  });

  const orders = data?.orders || [];

  useEffect(() => {
    const activeNew = orders.filter((o: any) => o.status === 'new');
    if (initialLoadRef.current) {
      orders.forEach((o: any) => seenKotIdsRef.current.add(o.id));
      if (orders.length > 0) initialLoadRef.current = false;
      return;
    }
    let hasBrandNew = false;
    for (const o of activeNew) {
      if (!seenKotIdsRef.current.has(o.id)) {
        seenKotIdsRef.current.add(o.id);
        hasBrandNew = true;
      }
    }
    if (hasBrandNew && soundEnabled) {
      playNewKotChime();
    }
  }, [orders, soundEnabled]);

  const statusMut = useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: string; reason?: string }) =>
      apiFetch(`/kot/${id}/status`, {
        method: 'PATCH',
        body: { status, cancellationReason: reason },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kot-orders'] }),
  });

  const stations = useMemo(() => {
    const set = new Set<string>();
    orders.forEach((o: any) => set.add(o.station || 'Main Kitchen'));
    return Array.from(set).sort();
  }, [orders]);

  const visibleOrders = useMemo(() => {
    if (selectedStation === 'all') return orders;
    return orders.filter((o: any) => (o.station || 'Main Kitchen') === selectedStation);
  }, [orders, selectedStation]);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <ChefHat className="w-6 h-6 text-[#F00018]" /> Kitchen Display System (KDS / KOT)
            </h1>
            <p className="text-sm text-slate-500">
              Station-routed live order queue fed directly from Restaurant POS &amp; Room Service. Auto-refreshes every 6 seconds.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setIncludeServed(!includeServed)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-semibold ${
                includeServed ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              <History className="w-3.5 h-3.5" /> {includeServed ? 'Showing All History' : 'Active Queue Only'}
            </button>
            <button
              onClick={() => {
                const next = !soundEnabled;
                setSoundEnabled(next);
                if (next) playNewKotChime();
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold ${
                soundEnabled ? 'bg-[#050A32] text-white border-[#050A32]' : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              Audio Alerts: {soundEnabled ? 'ON' : 'MUTED'}
            </button>
          </div>
        </div>

        {/* Station Filter Pills */}
        {stations.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => setSelectedStation('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                selectedStation === 'all' ? 'bg-[#050A32] text-white' : 'bg-white border border-slate-200 text-slate-600'
              }`}
            >
              All Stations ({orders.length})
            </button>
            {stations.map((st) => (
              <button
                key={st}
                onClick={() => setSelectedStation(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  selectedStation === st ? 'bg-[#F00018] text-white' : 'bg-white border border-slate-200 text-slate-600'
                }`}
              >
                {st} ({orders.filter((o: any) => (o.station || 'Main Kitchen') === st).length})
              </button>
            ))}
          </div>
        )}

        {visibleOrders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <h3 className="font-bold text-slate-900">All Kitchen Orders Cleared</h3>
            <p className="text-sm text-slate-500">
              New food orders placed in POS &amp; Billing will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleOrders.map((k: any) => {
              const elapsedMin = Math.max(0, Math.floor((now - new Date(k.created_at).getTime()) / 60_000));
              const isOverdue = elapsedMin >= 20 && !['ready', 'served', 'cancelled'].includes(k.status);
              const next = NEXT_STAGE[k.status];

              return (
                <div
                  key={k.id}
                  className={`bg-white rounded-2xl border-2 p-5 flex flex-col justify-between gap-4 shadow-xs ${
                    k.status === 'cancelled'
                      ? 'border-slate-300 opacity-60'
                      : isOverdue
                        ? 'border-red-500 bg-red-50/20'
                        : k.status === 'ready' || k.status === 'served'
                          ? 'border-emerald-500'
                          : k.status === 'preparing'
                            ? 'border-amber-400'
                            : 'border-[#050A32]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-base text-[#050A32]">{k.kot_number}</span>
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-[10px] font-bold uppercase text-slate-600">
                            {k.station || 'Main Kitchen'}
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-slate-700 mt-0.5">
                          {k.table_label ? `Table ${k.table_label}` : k.room_label ? `Room ${k.room_label}` : k.order_type?.replace('_', ' ')}
                          {k.guest_name ? ` · ${k.guest_name}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {k.order_number} · {k.outlet_name}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                          isOverdue ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" /> {elapsedMin}m
                      </span>
                    </div>

                    <div className="divide-y divide-slate-100 border-y border-slate-100 py-2">
                      {(k.items || []).map((item: any) => (
                        <div key={item.id} className="py-1.5 flex items-start justify-between gap-2 text-sm">
                          <span className="font-semibold text-slate-900">
                            <span className="font-mono text-[#F00018] mr-1.5">{Number(item.quantity)}×</span>
                            {item.productName}
                          </span>
                          {item.specialInstructions && (
                            <span className="text-xs text-amber-700 italic">{item.specialInstructions}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-slate-500">
                      <Flame className="w-3.5 h-3.5 text-amber-500" /> {k.status}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {!['served', 'cancelled'].includes(k.status) && (
                        <button
                          onClick={() => {
                            const reason = window.prompt('Reason for cancelling this KOT?', 'Guest modified order');
                            if (reason && reason.trim()) {
                              statusMut.mutate({ id: k.id, status: 'cancelled', reason: reason.trim() });
                            }
                          }}
                          className="p-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50"
                          title="Cancel KOT"
                        >
                          <Ban className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {next && (
                        <button
                          onClick={() => statusMut.mutate({ id: k.id, status: next.status })}
                          className="px-4 py-2.5 rounded-xl bg-[#050A32] hover:bg-[#0d1552] text-white text-xs font-bold"
                        >
                          {next.label} →
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
