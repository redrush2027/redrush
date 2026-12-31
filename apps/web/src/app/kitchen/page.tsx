'use client';

import React, { useState, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { ChefHat, Clock, Volume2, VolumeX, CheckCircle2, Flame } from 'lucide-react';

const NEXT_STAGE: Record<string, { status: string; label: string }> = {
  new: { status: 'accepted', label: 'Accept Order' },
  accepted: { status: 'preparing', label: 'Start Preparing' },
  preparing: { status: 'ready', label: 'Mark Ready' },
  ready: { status: 'served', label: 'Mark Served' },
};

export default function KitchenDisplayPage() {
  const { selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const { data } = useQuery({
    queryKey: ['kot-orders', selectedPropertyId],
    queryFn: () => apiFetch(`/kot?propertyId=${selectedPropertyId}`),
    refetchInterval: 8000,
  });

  const statusMut = useMutation({
    mutationFn: ({ id, status, reason }: { id: string; status: string; reason?: string }) =>
      apiFetch(`/kot/${id}/status`, {
        method: 'PATCH',
        body: { status, cancellationReason: reason },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['kot-orders'] }),
  });

  const orders = data?.orders || [];

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <ChefHat className="w-6 h-6 text-[#F00018]" /> Kitchen Display System (KDS / KOT)
            </h1>
            <p className="text-sm text-slate-500">
              Touchscreen-friendly live order queue fed directly from POS. Auto-refreshes every 8 seconds.
            </p>
          </div>
          <button
            onClick={() => setSoundEnabled(!soundEnabled)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl border text-xs font-semibold ${
              soundEnabled ? 'bg-[#050A32] text-white border-[#050A32]' : 'bg-white text-slate-600 border-slate-200'
            }`}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            Audio Alerts: {soundEnabled ? 'ON' : 'MUTED'}
          </button>
        </div>

        {orders.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-14 text-center space-y-2">
            <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
            <h3 className="font-bold text-slate-900">All Kitchen Orders Cleared</h3>
            <p className="text-sm text-slate-500">
              New food orders placed in POS &amp; Billing will appear here automatically.
            </p>
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {orders.map((k: any) => {
              const elapsedMin = Math.max(0, Math.floor((now - new Date(k.created_at).getTime()) / 60_000));
              const isOverdue = elapsedMin >= 20 && k.status !== 'ready';
              const next = NEXT_STAGE[k.status];

              return (
                <div
                  key={k.id}
                  className={`bg-white rounded-2xl border-2 p-5 flex flex-col justify-between gap-4 shadow-xs ${
                    isOverdue
                      ? 'border-red-500 bg-red-50/20'
                      : k.status === 'ready'
                      ? 'border-emerald-500'
                      : k.status === 'preparing'
                      ? 'border-amber-400'
                      : 'border-[#050A32]'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <div className="font-mono font-bold text-base text-[#050A32]">{k.kot_number}</div>
                        <div className="text-xs text-slate-500">
                          {k.table_label ? `Table ${k.table_label}` : k.room_label ? `Room ${k.room_label}` : k.order_type}
                          {k.guest_name ? ` · ${k.guest_name}` : ''}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold ${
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
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
