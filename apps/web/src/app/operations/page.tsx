'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import {
  TrendingUp,
  Wallet,
  Wrench,
  Globe2,
  Plus,
  RefreshCw,
  CheckCircle2,
  PackageSearch,
} from 'lucide-react';

export default function OperationsAndOtaPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'ota' | 'yield' | 'wallet' | 'maintenance'>('ota');
  const [banner, setBanner] = useState('');

  const defaultPropId =
    selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const [yieldForm, setYieldForm] = useState({
    name: 'Holiday Peak Surge',
    minOccupancyPercent: 75,
    maxOccupancyPercent: 100,
    priceAdjustmentPercent: 20,
    minLosNights: 2,
    applyWeekendsOnly: true,
  });

  const [ticketForm, setTicketForm] = useState({
    roomId: '',
    title: '',
    category: 'hvac',
    priority: 'high',
    autoBlockRoom: true,
  });

  const [lfForm, setLfForm] = useState({ itemName: '', foundLocation: 'Lakeside Deck', description: '' });
  const [otaMapForm, setOtaMapForm] = useState({
    channelId: '',
    categoryId: '',
    unitId: '',
    otaPropertyId: '',
    externalRoomId: '',
    externalRatePlanId: '',
    notes: '',
  });

  const { data: otaData } = useQuery({
    queryKey: ['enterprise-ota', selectedPropertyId],
    queryFn: () => apiFetch(`/enterprise/ota?propertyId=${selectedPropertyId}`),
    enabled: tab === 'ota',
  });

  const { data: yieldData } = useQuery({
    queryKey: ['enterprise-yield', selectedPropertyId],
    queryFn: () => apiFetch(`/enterprise/yield?propertyId=${selectedPropertyId}`),
    enabled: tab === 'yield',
  });

  const { data: walletData } = useQuery({
    queryKey: ['enterprise-wallets'],
    queryFn: () => apiFetch('/enterprise/wallets'),
    enabled: tab === 'wallet',
  });

  const { data: maintData } = useQuery({
    queryKey: ['enterprise-maintenance', selectedPropertyId],
    queryFn: () => apiFetch(`/enterprise/maintenance?propertyId=${selectedPropertyId}`),
    enabled: tab === 'maintenance',
  });

  const { data: roomsData } = useQuery({
    queryKey: ['enterprise-rooms', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/rooms?propertyId=${selectedPropertyId}`),
    enabled: tab === 'maintenance' || tab === 'ota',
  });

  const { data: catData } = useQuery({
    queryKey: ['enterprise-categories', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/categories?propertyId=${selectedPropertyId}`),
    enabled: tab === 'ota',
  });

  const saveOtaMapMut = useMutation({
    mutationFn: () =>
      apiFetch('/enterprise/ota/mappings', {
        method: 'POST',
        body: {
          propertyId: defaultPropId,
          channelId: otaMapForm.channelId,
          categoryId: otaMapForm.categoryId,
          unitId: otaMapForm.unitId || null,
          otaPropertyId: otaMapForm.otaPropertyId || null,
          externalRoomId: otaMapForm.externalRoomId,
          externalRatePlanId: otaMapForm.externalRatePlanId || undefined,
          notes: otaMapForm.notes || undefined,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enterprise-ota'] });
      setOtaMapForm((f) => ({ ...f, externalRoomId: '', externalRatePlanId: '', notes: '' }));
      setBanner('OTA category/unit mapping saved (no external listing modified).');
    },
  });

  const syncOtaMut = useMutation({
    mutationFn: (channelId: string) => apiFetch(`/enterprise/ota/${channelId}/sync`, { method: 'POST' }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['enterprise-ota'] });
      setBanner(res.message);
    },
  });

  const createYieldMut = useMutation({
    mutationFn: () =>
      apiFetch('/enterprise/yield', { method: 'POST', body: { ...yieldForm, propertyId: defaultPropId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enterprise-yield'] });
      setBanner('Dynamic yield pricing rule saved.');
    },
  });

  const walletTxMut = useMutation({
    mutationFn: ({ walletId, type, amount }: { walletId: string; type: string; amount: number }) =>
      apiFetch(`/enterprise/wallets/${walletId}/transact`, {
        method: 'POST',
        body: { type, amount, propertyId: defaultPropId },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enterprise-wallets'] });
      setBanner('Guest wallet balance & loyalty points updated.');
    },
  });

  const createTicketMut = useMutation({
    mutationFn: () =>
      apiFetch('/enterprise/maintenance/tickets', {
        method: 'POST',
        body: { ...ticketForm, propertyId: defaultPropId, roomId: ticketForm.roomId || undefined },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enterprise-maintenance'] });
      qc.invalidateQueries({ queryKey: ['visual-board'] });
      setTicketForm({ roomId: '', title: '', category: 'hvac', priority: 'high', autoBlockRoom: true });
      setBanner('Maintenance ticket logged (and room auto-blocked if selected).');
    },
  });

  const resolveTicketMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/enterprise/maintenance/tickets/${id}`, { method: 'PATCH', body: { status: 'resolved' } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enterprise-maintenance'] });
      qc.invalidateQueries({ queryKey: ['visual-board'] });
      setBanner('Maintenance ticket resolved and room block automatically lifted.');
    },
  });

  const createLfMut = useMutation({
    mutationFn: () =>
      apiFetch('/enterprise/lost-and-found', { method: 'POST', body: { ...lfForm, propertyId: defaultPropId } }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enterprise-maintenance'] });
      setLfForm({ itemName: '', foundLocation: 'Lakeside Deck', description: '' });
      setBanner('Lost & Found item logged.');
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">OTA Hub, Dynamic Yield, Loyalty &amp; Engineering</h1>
            <p className="text-sm text-slate-500">
              Enterprise PMS pillars: OTA Channel Manager, occupancy-based dynamic pricing, cashless guest wallets, preventative maintenance &amp; Lost &amp; Found.
            </p>
          </div>
          <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
            {[
              { id: 'ota', label: 'OTA Channels', icon: Globe2 },
              { id: 'yield', label: 'Dynamic Yield', icon: TrendingUp },
              { id: 'wallet', label: 'Loyalty Wallet', icon: Wallet },
              { id: 'maintenance', label: 'Engineering & L&F', icon: Wrench },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}

        {/* TAB 1: OTA CHANNEL MANAGER HUB */}
        {tab === 'ota' && (
          <div className="space-y-5">
            <div className="grid md:grid-cols-2 gap-4">
              {(otaData?.channels || []).map((ch: any) => (
                <div key={ch.id} className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-bold text-slate-900">{ch.display_name}</h3>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase bg-amber-50 text-amber-800">
                        {ch.status.replace(/_/g, ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">{ch.last_message}</p>
                    <div className="text-xs font-mono text-slate-600 mt-2">
                      Default Channel Markup: <strong>+{ch.rate_markup_percent}%</strong>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                    <span className="text-[11px] text-slate-400">
                      {ch.last_sync_at ? `Last check: ${new Date(ch.last_sync_at).toLocaleTimeString()}` : 'Never synced'}
                    </span>
                    <button
                      onClick={() => syncOtaMut.mutate(ch.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Test ARI Push
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Category & Unit Level OTA Mapping Structure (Preparation Only) */}
            <div className="grid lg:grid-cols-5 gap-5">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveOtaMapMut.mutate();
                }}
                className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
              >
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Prepare OTA Category / Unit Mapping</h3>
                  <p className="text-[11px] text-slate-500">
                    Maps PMS river categories or individual units to external OTA IDs. Does not modify live OTA accounts.
                  </p>
                </div>
                <select
                  required
                  value={otaMapForm.channelId}
                  onChange={(e) => setOtaMapForm({ ...otaMapForm, channelId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                >
                  <option value="">Select OTA Channel *</option>
                  {(otaData?.channels || []).map((ch: any) => (
                    <option key={ch.id} value={ch.id}>{ch.display_name}</option>
                  ))}
                </select>
                <select
                  required
                  value={otaMapForm.categoryId}
                  onChange={(e) => setOtaMapForm({ ...otaMapForm, categoryId: e.target.value, unitId: '' })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                >
                  <option value="">Select PMS Category *</option>
                  {(catData?.categories || []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.internal_name})</option>
                  ))}
                </select>
                <select
                  value={otaMapForm.unitId}
                  onChange={(e) => setOtaMapForm({ ...otaMapForm, unitId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                >
                  <option value="">Map Entire Category (or pick specific unit)</option>
                  {(roomsData?.rooms || [])
                    .filter((rm: any) => !otaMapForm.categoryId || rm.category_id === otaMapForm.categoryId)
                    .map((rm: any) => (
                      <option key={rm.id} value={rm.id}>{rm.name} ({rm.unit_code})</option>
                    ))}
                </select>
                <input
                  placeholder="OTA Property ID (optional)"
                  value={otaMapForm.otaPropertyId}
                  onChange={(e) => setOtaMapForm({ ...otaMapForm, otaPropertyId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <input
                  required
                  placeholder="OTA Room / Category / Unit ID *"
                  value={otaMapForm.externalRoomId}
                  onChange={(e) => setOtaMapForm({ ...otaMapForm, externalRoomId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <input
                  placeholder="OTA Rate Plan ID (optional)"
                  value={otaMapForm.externalRatePlanId}
                  onChange={(e) => setOtaMapForm({ ...otaMapForm, externalRatePlanId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={saveOtaMapMut.isPending}
                  className="w-full py-2.5 rounded-xl bg-[#F00018] text-white text-xs font-bold"
                >
                  {saveOtaMapMut.isPending ? 'Saving Mapping...' : 'Save OTA Mapping'}
                </button>
              </form>

              <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-5 overflow-x-auto">
                <h3 className="font-bold text-slate-900 text-sm mb-3">Saved OTA Room &amp; Unit Mappings</h3>
                {(otaData?.mappings || []).length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">
                    No OTA mappings configured yet. Use the form on the left to prepare channel IDs for Ganga, Godavari, Krishna, Yamuna, Sindhu, Brahmaputra, Narmada, Kaveri, or Tungabhadra.
                  </p>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-2">Channel</th>
                        <th className="px-3 py-2">PMS Category / Unit</th>
                        <th className="px-3 py-2">OTA Property</th>
                        <th className="px-3 py-2">OTA Room ID</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(otaData?.mappings || []).map((m: any) => (
                        <tr key={m.id}>
                          <td className="px-3 py-2 font-semibold">{m.channel_name}</td>
                          <td className="px-3 py-2">
                            <div className="font-bold text-slate-900">{m.unit_display_name || m.category_name}</div>
                            <div className="text-[11px] text-slate-500">{m.category_name} ({m.internal_category_name})</div>
                          </td>
                          <td className="px-3 py-2 font-mono">{m.ota_property_id || '—'}</td>
                          <td className="px-3 py-2 font-mono text-[#050A32] font-semibold">{m.external_room_id}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DYNAMIC YIELD PRICING */}
        {tab === 'yield' && (
          <div className="space-y-5">
            <div className="bg-[#050A32] text-white rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-cyan-300 uppercase font-bold">Live Occupancy Yield Signal</div>
                <div className="text-2xl font-bold font-mono mt-1">
                  {yieldData?.currentOccupancy ?? 0}% Occupancy → Active Rate Adjustment:{' '}
                  <span className="text-[#F00018]">
                    {(yieldData?.activeAdjustmentPercent || 0) >= 0 ? '+' : ''}
                    {yieldData?.activeAdjustmentPercent ?? 0}%
                  </span>
                </div>
              </div>
              <div className="text-xs text-slate-300">
                Matched Rule: <strong>{yieldData?.matchedRule?.name || 'Standard Base Rate'}</strong>
              </div>
            </div>

            <div className="grid lg:grid-cols-2 gap-6">
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-bold text-slate-900">Active Yield &amp; Min-LOS Rules</h2>
                {(yieldData?.rules || []).map((r: any) => (
                  <div key={r.id} className="p-3.5 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{r.name}</div>
                      <div className="text-slate-500">
                        Occupancy {r.min_occupancy_percent}%–{r.max_occupancy_percent}% · Min Stay: {r.min_los_nights} night(s)
                        {r.apply_weekends_only ? ' · Weekends Only' : ''}
                      </div>
                    </div>
                    <span className={`font-mono font-bold text-sm ${Number(r.price_adjustment_percent) >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {Number(r.price_adjustment_percent) >= 0 ? '+' : ''}{r.price_adjustment_percent}%
                    </span>
                  </div>
                ))}
              </div>

              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <h2 className="font-bold text-slate-900">Add Dynamic Yield Rule</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    createYieldMut.mutate();
                  }}
                  className="space-y-3 text-xs"
                >
                  <input required value={yieldForm.name} onChange={(e) => setYieldForm({ ...yieldForm, name: e.target.value })} placeholder="Rule Name" className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-slate-500">Min Occ %</label>
                      <input type="number" value={yieldForm.minOccupancyPercent} onChange={(e) => setYieldForm({ ...yieldForm, minOccupancyPercent: Number(e.target.value) })} className="w-full px-2.5 py-2 rounded-lg border font-mono" />
                    </div>
                    <div>
                      <label className="text-slate-500">Adjustment %</label>
                      <input type="number" value={yieldForm.priceAdjustmentPercent} onChange={(e) => setYieldForm({ ...yieldForm, priceAdjustmentPercent: Number(e.target.value) })} className="w-full px-2.5 py-2 rounded-lg border font-mono" />
                    </div>
                    <div>
                      <label className="text-slate-500">Min Nights</label>
                      <input type="number" min="1" value={yieldForm.minLosNights} onChange={(e) => setYieldForm({ ...yieldForm, minLosNights: Number(e.target.value) })} className="w-full px-2.5 py-2 rounded-lg border font-mono" />
                    </div>
                  </div>
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-[#F00018] text-white font-bold">
                    <Plus className="w-3.5 h-3.5 inline mr-1" /> Save Yield Rule
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: GUEST LOYALTY & CASHLESS WALLET */}
        {tab === 'wallet' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Guest &amp; QR Wallet</th>
                  <th className="px-4 py-3">Loyalty Tier</th>
                  <th className="px-4 py-3 text-right">Points</th>
                  <th className="px-4 py-3 text-right">Cashless Balance</th>
                  <th className="px-4 py-3 text-right">Quick Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(walletData?.wallets || []).map((w: any) => (
                  <tr key={w.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{w.guest_name}</div>
                      <div className="text-xs font-mono text-slate-400">{w.qr_wallet_token} · {w.guest_mobile}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase bg-indigo-50 text-indigo-700">
                        {w.tier}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold">{w.loyalty_points} pts</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#050A32]">{formatINR(w.wallet_balance)}</td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button
                        onClick={() => walletTxMut.mutate({ walletId: w.id, type: 'topup', amount: 2000 })}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        +₹2,000 Top-up
                      </button>
                      <button
                        onClick={() => walletTxMut.mutate({ walletId: w.id, type: 'spend_activity', amount: 500 })}
                        disabled={Number(w.wallet_balance) < 500}
                        className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold disabled:opacity-40"
                      >
                        -₹500 Tap Spend
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: ENGINEERING MAINTENANCE & LOST & FOUND */}
        {tab === 'maintenance' && (
          <div className="grid lg:grid-cols-2 gap-6">
            {/* Engineering Maintenance Tickets */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[#F00018]" /> Engineering Maintenance (Auto-Blocks Rooms)
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createTicketMut.mutate();
                }}
                className="space-y-2.5 text-xs border-b pb-4"
              >
                <input required placeholder="Issue (e.g. Pool Villa AC Compressor Fault)" value={ticketForm.title} onChange={(e) => setTicketForm({ ...ticketForm, title: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                <div className="grid grid-cols-2 gap-2">
                  <select value={ticketForm.roomId} onChange={(e) => setTicketForm({ ...ticketForm, roomId: e.target.value })} className="px-3 py-2 rounded-lg border">
                    <option value="">General Facility (No Room)</option>
                    {(roomsData?.rooms || []).map((r: any) => (
                      <option key={r.id} value={r.id}>{r.room_number} — {r.name}</option>
                    ))}
                  </select>
                  <select value={ticketForm.category} onChange={(e) => setTicketForm({ ...ticketForm, category: e.target.value })} className="px-3 py-2 rounded-lg border">
                    <option value="hvac">HVAC / AC</option>
                    <option value="plumbing">Plumbing</option>
                    <option value="electrical">Electrical</option>
                    <option value="pool">Pool / Water</option>
                    <option value="tent_gear">Tent Structure / Gear</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-slate-700">
                  <input type="checkbox" checked={ticketForm.autoBlockRoom} onChange={(e) => setTicketForm({ ...ticketForm, autoBlockRoom: e.target.checked })} />
                  Automatically block this unit from bookings until resolved
                </label>
                <button type="submit" className="w-full py-2 rounded-xl bg-[#050A32] text-white font-bold">Log Maintenance Ticket</button>
              </form>

              <div className="space-y-2">
                {(maintData?.tickets || []).map((t: any) => (
                  <div key={t.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{t.title}</div>
                      <div className="text-slate-500">
                        {t.room_number ? `Unit ${t.room_number}` : 'Facility'} · {t.category.toUpperCase()} · {t.status}
                      </div>
                    </div>
                    {t.status !== 'resolved' && (
                      <button
                        onClick={() => resolveTicketMut.mutate(t.id)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Resolve &amp; Unblock
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {/* Lost & Found */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <PackageSearch className="w-4 h-4 text-blue-600" /> Lost &amp; Found Register
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createLfMut.mutate();
                }}
                className="space-y-2.5 text-xs border-b pb-4"
              >
                <input required placeholder="Item Found (e.g. Ray-Ban Sunglasses, AirPods)" value={lfForm.itemName} onChange={(e) => setLfForm({ ...lfForm, itemName: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                <input required placeholder="Location Found (e.g. Cottage LC-101, Zipline Deck)" value={lfForm.foundLocation} onChange={(e) => setLfForm({ ...lfForm, foundLocation: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
                <button type="submit" className="w-full py-2 rounded-xl bg-[#F00018] text-white font-bold">Log Lost &amp; Found Item</button>
              </form>
              <div className="space-y-2">
                {(maintData?.lostAndFound || []).map((lf: any) => (
                  <div key={lf.id} className="p-3 rounded-xl border border-slate-200 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{lf.item_name}</div>
                      <div className="text-slate-500">Found at: {lf.found_location}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 font-semibold uppercase">{lf.status}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
