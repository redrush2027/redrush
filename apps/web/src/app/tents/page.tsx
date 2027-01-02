'use client';

import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, API_BASE, getStoredToken, formatINR, formatDate } from '@/lib/api';
import {
  Tent,
  CloudRain,
  Flame,
  Plus,
  CheckCircle2,
  ShieldAlert,
  Trash2,
  Handshake,
  Users,
  X,
  FileSpreadsheet,
  Upload,
  RotateCcw,
} from 'lucide-react';

export default function TentsAndGlampingPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'map' | 'b2b' | 'bulk' | 'addons'>('map');
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [customModalOpen, setCustomModalOpen] = useState(false);
  const [bulkEventLabel, setBulkEventLabel] = useState('New Year Event 2027');
  const [bulkCsvText, setBulkCsvText] = useState('');
  const [bulkFilename, setBulkFilename] = useState('');

  const defaultPropId =
    selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const [customForm, setCustomForm] = useState({
    categoryId: '',
    namePrefix: 'New Year Family Tent',
    prefix: 'NYT',
    count: 3,
    adultCapacity: 4,
    childCapacity: 2,
    tentStyle: 'family' as 'couple' | 'family' | 'group' | 'custom',
    isTemporaryEventTent: true,
    eventLabel: 'New Year Eve 2027',
  });

  const [partnerForm, setPartnerForm] = useState({ name: '', contactName: '', phone: '', commissionPercent: 10 });
  const [selectedPartnerLedgerId, setSelectedPartnerLedgerId] = useState<string | null>(null);
  const [allotmentForm, setAllotmentForm] = useState({
    partnerId: '',
    categoryId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10),
    allottedCount: 5,
    netRate: 4500,
    notes: '',
  });

  const [holdForm, setHoldForm] = useState({
    zoneName: 'Forest Glamping Zone',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
    severity: 'warning',
    reason: 'Heavy monsoon wind advisory for outdoor tent zone',
  });

  const [addonForm, setAddonForm] = useState({ name: '', category: 'camping', price: 999, pricingUnit: 'per_booking' });

  const { data } = useQuery({
    queryKey: ['glamping-overview', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/glamping/overview?propertyId=${selectedPropertyId}`),
  });

  const { data: batchesData } = useQuery({
    queryKey: ['bulk-import-batches', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/bulk-import/batches?propertyId=${selectedPropertyId}`),
    enabled: tab === 'bulk',
  });

  const { data: partnerLedger } = useQuery({
    queryKey: ['b2b-partner-ledger', selectedPartnerLedgerId],
    queryFn: () => apiFetch(`/pms/b2b/partners/${selectedPartnerLedgerId}/ledger`),
    enabled: Boolean(selectedPartnerLedgerId),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['glamping-overview'] });
    qc.invalidateQueries({ queryKey: ['bulk-import-batches'] });
    qc.invalidateQueries({ queryKey: ['visual-board'] });
    qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
  };

  const downloadBulkTemplate = async () => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE}/pms/bulk-import/template?propertyId=${selectedPropertyId}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'rentcot-inventory-import-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const uploadBulkMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/bulk-import/upload', {
        method: 'POST',
        body: {
          propertyId: defaultPropId,
          eventLabel: bulkEventLabel,
          filename: bulkFilename || 'inventory-import.csv',
          csvText: bulkCsvText,
        },
      }),
    onSuccess: (res: any) => {
      refresh();
      setBulkCsvText('');
      setBulkFilename('');
      setBanner(
        `Batch ${res.batch.batch_code} applied: created ${res.batch.created_count} unit(s), renamed/updated ${res.batch.updated_count} unit(s).`,
      );
    },
    onError: (e: any) => setErrorMsg(e.message || 'Bulk upload failed'),
  });

  const rollbackBatchMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/pms/bulk-import/batches/${id}/rollback`, { method: 'POST' }),
    onSuccess: (res: any) => {
      refresh();
      setBanner(
        `Batch ${res.batch.batch_code} rolled back: removed ${res.removedCount} event unit(s) and restored ${res.restoredCount} renamed unit(s).`,
      );
    },
    onError: (e: any) => setErrorMsg(e.message || 'Rollback failed'),
  });

  const createCustomMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/glamping/tents/custom', {
        method: 'POST',
        body: {
          ...customForm,
          propertyId: defaultPropId,
          categoryId:
            customForm.categoryId ||
            data?.categories?.find((c: any) => c.accommodation_type === 'tent')?.id ||
            data?.categories?.[0]?.id,
        },
      }),
    onSuccess: (res: any) => {
      refresh();
      setCustomModalOpen(false);
      setBanner(`Added ${res.count} custom/event tent(s) to live inventory.`);
    },
    onError: (e: any) => setErrorMsg(e.message),
  });

  const removeTentMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/pms/glamping/tents/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      refresh();
      setBanner('Temporary event tent removed from active inventory.');
    },
    onError: (e: any) => setErrorMsg(e.message),
  });

  const updateCatMut = useMutation({
    mutationFn: ({ id, pricingMode }: { id: string; pricingMode: 'per_unit' | 'per_person' }) =>
      apiFetch(`/pms/glamping/categories/${id}`, { method: 'PATCH', body: { pricingMode } }),
    onSuccess: () => {
      refresh();
      setBanner('Updated pricing mode (Per Tent vs. Per Person).');
    },
  });

  const createPartnerMut = useMutation({
    mutationFn: () => apiFetch('/pms/b2b/partners', { method: 'POST', body: partnerForm }),
    onSuccess: () => {
      refresh();
      setErrorMsg('');
      setPartnerForm({ name: '', contactName: '', phone: '', commissionPercent: 10 });
      setBanner('B2B Partner added.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to add B2B partner'),
  });

  const createAllotmentMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/b2b/allotments', {
        method: 'POST',
        body: {
          ...allotmentForm,
          propertyId: defaultPropId,
          partnerId: allotmentForm.partnerId || data?.partners?.[0]?.id,
          categoryId:
            allotmentForm.categoryId ||
            data?.categories?.find((c: any) => c.accommodation_type === 'tent')?.id ||
            data?.categories?.[0]?.id,
        },
      }),
    onSuccess: () => {
      refresh();
      setErrorMsg('');
      setBanner('B2B Partner tent allotment blocked successfully.');
    },
    onError: (e: any) => setErrorMsg(e.message),
  });

  const partnerSaleMut = useMutation({
    mutationFn: ({ id, soldDelta, release }: { id: string; soldDelta?: number; release?: boolean }) =>
      apiFetch(`/pms/b2b/allotments/${id}/record-sale`, { method: 'PATCH', body: { soldDelta, release } }),
    onSuccess: () => {
      refresh();
      setBanner('B2B Partner sales count updated.');
    },
    onError: (e: any) => setErrorMsg(e.message),
  });

  const createHoldMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/glamping/weather-holds', { method: 'POST', body: { ...holdForm, propertyId: defaultPropId } }),
    onSuccess: () => {
      refresh();
      setBanner(`Weather safety hold issued for ${holdForm.zoneName}.`);
    },
  });

  const releaseHoldMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/pms/glamping/weather-holds/${id}/release`, { method: 'PATCH' }),
    onSuccess: () => {
      refresh();
      setBanner('Weather safety hold lifted.');
    },
  });

  const createAddonMut = useMutation({
    mutationFn: () =>
      apiFetch('/pms/glamping/addons', { method: 'POST', body: { ...addonForm, propertyId: defaultPropId } }),
    onSuccess: () => {
      refresh();
      setAddonForm({ name: '', category: 'camping', price: 999, pricingUnit: 'per_booking' });
      setBanner('Camping/adventure add-on bundle saved.');
    },
  });

  const unitsByZone = useMemo(() => {
    const groups: Record<string, any[]> = {};
    for (const u of data?.units || []) {
      const z = u.zone_name || 'Main Resort';
      if (!groups[z]) groups[z] = [];
      groups[z].push(u);
    }
    return groups;
  }, [data?.units]);

  const activeHoldZones = new Set((data?.weatherHolds || []).map((h: any) => h.zone_name));
  const summary = data?.summary;

  return (
    <AppShell>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Tent className="w-6 h-6 text-[#F00018]" /> Tents, Glamping &amp; B2B Allotments
            </h1>
            <p className="text-sm text-slate-500">
              Live vacant/occupied tent counts, adult &amp; kid capacities, temporary event tents, and B2B partner blocks.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setCustomModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-bold shadow-xs"
            >
              <Plus className="w-4 h-4" /> Add Custom / Event Tents
            </button>
            <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
              {[
                { id: 'map', label: 'Zone Map', icon: Tent },
                { id: 'b2b', label: 'B2B Partners', icon: Handshake },
                { id: 'bulk', label: 'Excel Import & Rollback', icon: FileSpreadsheet },
                { id: 'addons', label: 'Add-Ons & Weather', icon: Flame },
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
        </div>

        {/* Live Tent & Inventory Status Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Vacant Tents</div>
            <div className="text-2xl font-bold font-mono text-emerald-700 mt-1">{summary?.vacantTents ?? 0}</div>
            <div className="text-[11px] text-slate-400">of {summary?.totalTents ?? 0} total tents</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Occupied Tents</div>
            <div className="text-2xl font-bold font-mono text-blue-700 mt-1">{summary?.occupiedTents ?? 0}</div>
            <div className="text-[11px] text-slate-400">Active guest stays</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">Extra Event Tents</div>
            <div className="text-2xl font-bold font-mono text-[#F00018] mt-1">{summary?.temporaryEventTents ?? 0}</div>
            <div className="text-[11px] text-slate-400">Removable post-event</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4">
            <div className="text-[11px] font-semibold uppercase text-slate-500">B2B Allotted</div>
            <div className="text-2xl font-bold font-mono text-[#050A32] mt-1">{summary?.b2bAllottedTotal ?? 0}</div>
            <div className="text-[11px] text-slate-400">Sold: {summary?.b2bSoldTotal ?? 0}</div>
          </div>
          <div className="bg-white rounded-xl border border-slate-200 p-4 col-span-2 sm:col-span-1">
            <div className="text-[11px] font-semibold uppercase text-slate-500">All Vacant Units</div>
            <div className="text-2xl font-bold font-mono text-slate-900 mt-1">{summary?.vacantUnits ?? 0}</div>
            <div className="text-[11px] text-slate-400">of {summary?.totalUnits ?? 0} total units</div>
          </div>
        </div>

        {banner && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{errorMsg}</div>
        )}

        {/* TAB 1: ZONE MAP & CUSTOM EVENT TENTS */}
        {tab === 'map' && (
          <div className="space-y-6">
            {(data?.weatherHolds || []).map((h: any) => (
              <div
                key={h.id}
                className="p-4 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-sm text-amber-950"
              >
                <div className="flex items-center gap-2.5">
                  <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0" />
                  <div>
                    <strong>Weather Safety Hold — {h.zone_name}</strong> ({formatDate(h.start_date)} to {formatDate(h.end_date)})
                    <div className="text-xs text-amber-800">{h.reason}</div>
                  </div>
                </div>
                <button
                  onClick={() => releaseHoldMut.mutate(h.id)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-xs font-semibold"
                >
                  Release Hold
                </button>
              </div>
            ))}

            <div className="grid lg:grid-cols-2 gap-5">
              {Object.entries(unitsByZone).map(([zone, units]) => (
                <div
                  key={zone}
                  className={`bg-white rounded-2xl border p-5 space-y-4 ${
                    activeHoldZones.has(zone) ? 'border-amber-400' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="font-bold text-[#050A32]">{zone}</h3>
                      <span className="text-xs text-slate-500">
                        {units.filter((u) => u.operational_status === 'available').length} vacant / {units.length} total
                      </span>
                    </div>
                    {activeHoldZones.has(zone) && (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                        Weather Hold
                      </span>
                    )}
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    {units.map((u: any) => (
                      <div key={u.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-bold text-xs text-[#F00018]">{u.room_number}</span>
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-semibold capitalize ${
                              u.operational_status === 'occupied'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {u.operational_status === 'available' ? 'Vacant' : u.operational_status}
                          </span>
                        </div>
                        <div className="font-semibold text-xs text-slate-900">{u.name}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white border border-slate-200">
                            <Users className="w-3 h-3" /> {u.adult_capacity} Adults · {u.child_capacity} Kids
                          </span>
                          {u.tent_style && (
                            <span className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold capitalize">
                              {u.tent_style}
                            </span>
                          )}
                          {u.is_temporary_event_tent && (
                            <span className="px-2 py-0.5 rounded bg-red-50 text-[#F00018] font-semibold">
                              Event: {u.event_label || 'Extra'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between text-[11px] pt-1 border-t border-slate-200/70">
                          <span className="font-mono font-bold text-[#050A32]">
                            {formatINR(u.base_price)}/{u.pricing_mode === 'per_person' ? 'person' : 'night'}
                          </span>
                          {u.is_temporary_event_tent && u.operational_status !== 'occupied' && (
                            <button
                              onClick={() => removeTentMut.mutate(u.id)}
                              className="inline-flex items-center gap-1 text-red-600 hover:underline font-semibold"
                              title="Remove extra event tent after event ends"
                            >
                              <Trash2 className="w-3 h-3" /> Remove
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* Category Pricing Mode Switcher */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">Per-Tent vs. Per-Person Pricing Mode</h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {(data?.categories || []).map((c: any) => (
                  <div key={c.id} className="p-4 rounded-xl border border-slate-200 space-y-2">
                    <div className="font-semibold text-sm text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">{formatINR(c.base_price)} · Max {c.max_adults}A / {c.max_children}K</div>
                    <select
                      value={c.pricing_mode || 'per_unit'}
                      onChange={(e) =>
                        updateCatMut.mutate({ id: c.id, pricingMode: e.target.value as 'per_unit' | 'per_person' })
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
                    >
                      <option value="per_unit">Per Unit / Tent</option>
                      <option value="per_person">Per Person</option>
                    </select>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: B2B PARTNER ALLOTMENTS & SALES */}
        {tab === 'b2b' && (
          <div className="space-y-6">
            {/* Registered B2B Channel Partners Performance Strip */}
            {(data?.partners || []).length > 0 && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {(data?.partners || []).map((p: any) => (
                  <div key={p.id} className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="font-bold text-slate-900 text-sm">{p.name}</div>
                        <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-mono text-[10px] font-bold whitespace-nowrap shrink-0">
                          {p.code} · {p.commission_percent}%
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {p.contact_name || 'Partner Desk'} {p.phone ? `· ${p.phone}` : ''}
                      </div>
                      <div className="grid grid-cols-3 gap-2 mt-3 pt-2 border-t border-slate-100 text-xs">
                        <div>
                          <div className="text-[10px] text-slate-400 uppercase">Bookings</div>
                          <div className="font-mono font-bold text-slate-900">{p.bookings_count ?? 0}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 uppercase">Revenue</div>
                          <div className="font-mono font-bold text-emerald-700">{formatINR(p.gross_revenue ?? 0)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 uppercase">Allotted</div>
                          <div className="font-mono font-bold text-[#050A32]">{p.active_sold ?? 0}/{p.active_allotted ?? 0}</div>
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => setSelectedPartnerLedgerId(p.id)}
                      className="w-full py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#050A32]"
                    >
                      View Partner Ledger &amp; Bookings
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Selected Partner Commission Ledger Panel */}
            {selectedPartnerLedgerId && partnerLedger?.partner && (
              <div className="bg-white rounded-2xl border-2 border-[#050A32] p-5 space-y-4">
                <div className="flex items-center justify-between border-b pb-3">
                  <div>
                    <h3 className="font-bold text-slate-900">
                      B2B Partner Ledger — {partnerLedger.partner.name} ({partnerLedger.partner.code})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Active Bookings: <strong>{partnerLedger.summary.activeBookings}</strong> · Gross:{' '}
                      <strong>{formatINR(partnerLedger.summary.grossRevenue)}</strong> · Commission:{' '}
                      <strong>{formatINR(partnerLedger.summary.commissionTotal)}</strong> · Net to Resort:{' '}
                      <strong className="text-emerald-700">{formatINR(partnerLedger.summary.netPayableToResort)}</strong>
                    </p>
                  </div>
                  <button onClick={() => setSelectedPartnerLedgerId(null)}>
                    <X className="w-4 h-4 text-slate-400" />
                  </button>
                </div>
                {(partnerLedger.bookings || []).length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">No PMS reservations linked to this partner yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                        <tr>
                          <th className="px-3 py-2">Ref</th>
                          <th className="px-3 py-2">Guest</th>
                          <th className="px-3 py-2">Dates</th>
                          <th className="px-3 py-2">Status</th>
                          <th className="px-3 py-2 text-right">Total</th>
                          <th className="px-3 py-2 text-right">Commission</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {partnerLedger.bookings.map((b: any) => (
                          <tr key={b.id}>
                            <td className="px-3 py-2 font-mono font-semibold text-[#050A32]">{b.booking_reference}</td>
                            <td className="px-3 py-2">{b.guest_name}</td>
                            <td className="px-3 py-2">{formatDate(b.check_in_date)} → {formatDate(b.check_out_date)}</td>
                            <td className="px-3 py-2 capitalize">{b.status}</td>
                            <td className="px-3 py-2 text-right font-mono">{formatINR(b.total_amount)}</td>
                            <td className="px-3 py-2 text-right font-mono text-amber-700">{formatINR(b.commission_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div className="grid lg:grid-cols-2 gap-6">
              {/* Block Tents for B2B Partner */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-slate-900">Block Tent Allotment for B2B Partner</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    createAllotmentMut.mutate();
                  }}
                  className="space-y-3"
                >
                  <div className="grid sm:grid-cols-2 gap-2">
                    <select
                      value={allotmentForm.partnerId}
                      onChange={(e) => setAllotmentForm({ ...allotmentForm, partnerId: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    >
                      {(data?.partners || []).map((p: any) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.code})
                        </option>
                      ))}
                    </select>
                    <select
                      value={allotmentForm.categoryId}
                      onChange={(e) => setAllotmentForm({ ...allotmentForm, categoryId: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    >
                      {(data?.categories || []).map((c: any) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={allotmentForm.startDate}
                      onChange={(e) => setAllotmentForm({ ...allotmentForm, startDate: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                    <input
                      type="date"
                      value={allotmentForm.endDate}
                      onChange={(e) => setAllotmentForm({ ...allotmentForm, endDate: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-semibold text-slate-500">Allotted Tent Count</label>
                      <input
                        type="number"
                        min="1"
                        value={allotmentForm.allottedCount}
                        onChange={(e) => setAllotmentForm({ ...allotmentForm, allottedCount: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-semibold text-slate-500">Partner Net Rate (INR)</label>
                      <input
                        type="number"
                        min="0"
                        value={allotmentForm.netRate}
                        onChange={(e) => setAllotmentForm({ ...allotmentForm, netRate: Number(e.target.value) })}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                      />
                    </div>
                  </div>
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold">
                    Block Partner Allotment
                  </button>
                </form>
              </div>

              {/* Register New B2B Partner */}
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <h2 className="font-bold text-slate-900">Add New B2B Partner (Agency / Event Organizer)</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    createPartnerMut.mutate();
                  }}
                  className="space-y-3"
                >
                  <input
                    required
                    placeholder="Partner Name (e.g. Partner A — BookMyTrip Events)"
                    value={partnerForm.name}
                    onChange={(e) => setPartnerForm({ ...partnerForm, name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input
                      placeholder="Contact Person"
                      value={partnerForm.contactName}
                      onChange={(e) => setPartnerForm({ ...partnerForm, contactName: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                    <input
                      placeholder="Phone"
                      value={partnerForm.phone}
                      onChange={(e) => setPartnerForm({ ...partnerForm, phone: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-[#F00018] text-white text-xs font-bold">
                    Register B2B Partner
                  </button>
                </form>
              </div>
            </div>

            {/* Live Partner Allotments & Sales Table */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b text-left text-xs font-semibold text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Partner</th>
                    <th className="px-4 py-3">Category &amp; Dates</th>
                    <th className="px-4 py-3 text-right">Allotted</th>
                    <th className="px-4 py-3 text-right">Sold</th>
                    <th className="px-4 py-3 text-right">Remaining</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(data?.allotments || []).length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                        No B2B partner allotments blocked yet.
                      </td>
                    </tr>
                  ) : (
                    data.allotments.map((al: any) => {
                      const rem = Number(al.allotted_count) - Number(al.sold_count);
                      return (
                        <tr key={al.id}>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900">{al.partner_name}</div>
                            <div className="text-xs font-mono text-slate-400">{al.partner_code} · Net {formatINR(al.net_rate)}</div>
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <div className="font-medium">{al.category_name}</div>
                            <div className="text-slate-500">{formatDate(al.start_date)} → {formatDate(al.end_date)}</div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold">{al.allotted_count}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700">{al.sold_count}</td>
                          <td className="px-4 py-3 text-right font-mono font-bold text-[#F00018]">{rem}</td>
                          <td className="px-4 py-3 text-right space-x-1.5">
                            {al.status === 'active' ? (
                              <>
                                <button
                                  onClick={() => partnerSaleMut.mutate({ id: al.id, soldDelta: 1 })}
                                  disabled={rem <= 0}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-40"
                                >
                                  +1 Sold
                                </button>
                                <button
                                  onClick={() => partnerSaleMut.mutate({ id: al.id, release: true })}
                                  className="px-2.5 py-1 rounded-lg border border-slate-300 text-xs font-semibold"
                                >
                                  Release
                                </button>
                              </>
                            ) : (
                              <span className="text-xs uppercase text-slate-400">{al.status}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: BULK EXCEL/CSV IMPORT, DYNAMIC RENAMING & ONE-CLICK ROLLBACK */}
        {tab === 'bulk' && (
          <div className="space-y-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <FileSpreadsheet className="w-5 h-5 text-emerald-600" /> Bulk Excel/CSV Inventory Sync &amp; Event Tents
                  </h2>
                  <p className="text-xs text-slate-500 mt-1">
                    Download the live template to bulk-add 200+ event tents OR rename existing rooms/zones (e.g., Krishna 1–4 → Godavari 1–4). Every upload is logged and can be rolled back in one click.
                  </p>
                </div>
                <button
                  onClick={downloadBulkTemplate}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold shrink-0"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Download Excel / CSV Template
                </button>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Batch / Event Label</label>
                  <input
                    value={bulkEventLabel}
                    onChange={(e) => setBulkEventLabel(e.target.value)}
                    placeholder="e.g. New Year 2027 — 200 B2B Tents"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Upload Edited CSV / Excel File</label>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setBulkFilename(file.name);
                      const reader = new FileReader();
                      reader.onload = () => setBulkCsvText(String(reader.result || ''));
                      reader.readAsText(file);
                    }}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-xs bg-slate-50"
                  />
                </div>
              </div>

              {bulkCsvText && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3 text-xs text-emerald-900">
                  <span>
                    Loaded <strong>{bulkFilename}</strong> ({Math.max(0, bulkCsvText.trim().split('\n').length - 1)} data row(s) ready)
                  </span>
                  <button
                    onClick={() => uploadBulkMut.mutate()}
                    disabled={uploadBulkMut.isPending}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F00018] text-white font-bold"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {uploadBulkMut.isPending ? 'Importing...' : 'Apply Bulk Import'}
                  </button>
                </div>
              )}
            </div>

            {/* Import & Rollback Audit History Table */}
            <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="font-bold text-slate-900 text-sm">Import &amp; Rollback Audit History</h3>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                  <tr>
                    <th className="px-4 py-3">Batch Code &amp; Event</th>
                    <th className="px-4 py-3">Created / Renamed</th>
                    <th className="px-4 py-3">Imported At</th>
                    <th className="px-4 py-3">Status / Rollback Log</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(batchesData?.batches || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                        No bulk imports yet. Download the template above to bulk-add tents or rename units.
                      </td>
                    </tr>
                  ) : (
                    batchesData.batches.map((b: any) => (
                      <tr key={b.id}>
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-[#050A32]">{b.batch_code}</div>
                          <div className="text-slate-600">{b.event_label} ({b.filename})</div>
                        </td>
                        <td className="px-4 py-3 font-mono">
                          <span className="text-emerald-700 font-bold">+{b.created_count} new</span> ·{' '}
                          <span className="text-blue-700 font-bold">{b.updated_count} updated</span>
                        </td>
                        <td className="px-4 py-3 text-slate-600">
                          <div>{new Date(b.imported_at).toLocaleString()}</div>
                          <div className="text-[11px] text-slate-400">by {b.imported_by_name}</div>
                        </td>
                        <td className="px-4 py-3">
                          {b.status === 'rolled_back' ? (
                            <div>
                              <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-bold uppercase">
                                Rolled Back
                              </span>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {b.rolled_back_at ? new Date(b.rolled_back_at).toLocaleString() : ''} by {b.rolled_back_by_name}
                              </div>
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold uppercase">
                              Active
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {b.status === 'applied' && (
                            <button
                              onClick={() => rollbackBatchMut.mutate(b.id)}
                              disabled={rollbackBatchMut.isPending}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 border border-red-200 text-[#F00018] font-bold"
                            >
                              <RotateCcw className="w-3.5 h-3.5" /> Rollback Batch
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 4: ADD-ONS & WEATHER HOLDS */}
        {tab === 'addons' && (
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <Flame className="w-4 h-4 text-[#F00018]" /> Camping &amp; Adventure Add-On Bundles
              </h2>
              <div className="divide-y divide-slate-100">
                {(data?.addons || []).map((a: any) => (
                  <div key={a.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <div className="font-semibold text-slate-900">{a.name}</div>
                      <div className="text-[11px] uppercase text-slate-500">
                        {a.category} · {a.pricing_unit.replace('_', ' ')}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-[#050A32]">{formatINR(a.price)}</span>
                  </div>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createAddonMut.mutate();
                }}
                className="pt-3 border-t border-slate-100 grid sm:grid-cols-3 gap-2"
              >
                <input
                  required
                  placeholder="New add-on name"
                  value={addonForm.name}
                  onChange={(e) => setAddonForm({ ...addonForm, name: e.target.value })}
                  className="sm:col-span-2 px-3 py-2 rounded-lg border border-slate-300 text-xs"
                />
                <input
                  type="number"
                  required
                  value={addonForm.price}
                  onChange={(e) => setAddonForm({ ...addonForm, price: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
                <button type="submit" className="sm:col-span-3 py-2 rounded-lg bg-[#050A32] text-white text-xs font-semibold">
                  + Add Bundle
                </button>
              </form>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <h2 className="font-bold text-slate-900 flex items-center gap-2">
                <CloudRain className="w-4 h-4 text-blue-600" /> Issue Monsoon / Weather Safety Hold
              </h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  createHoldMut.mutate();
                }}
                className="space-y-3"
              >
                <select
                  value={holdForm.zoneName}
                  onChange={(e) => setHoldForm({ ...holdForm, zoneName: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  {Object.keys(unitsByZone).map((z) => (
                    <option key={z} value={z}>{z}</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input type="date" value={holdForm.startDate} onChange={(e) => setHoldForm({ ...holdForm, startDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
                  <input type="date" value={holdForm.endDate} onChange={(e) => setHoldForm({ ...holdForm, endDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-xs" />
                </div>
                <input required value={holdForm.reason} onChange={(e) => setHoldForm({ ...holdForm, reason: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
                <button type="submit" className="w-full py-2.5 rounded-xl bg-[#F00018] text-white text-xs font-bold">
                  Issue Zone Weather Hold
                </button>
              </form>
            </div>
          </div>
        )}
      </div>

      {/* Add Custom / Temporary Event Tents Modal */}
      {customModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900">Add Custom / Temporary Event Tents</h3>
              <button onClick={() => setCustomModalOpen(false)}><X className="w-5 h-5 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createCustomMut.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Tent Category</label>
                <select
                  value={customForm.categoryId}
                  onChange={(e) => setCustomForm({ ...customForm, categoryId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  {(data?.categories || []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.zone_name})</option>
                  ))}
                </select>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Tent Name / Label</label>
                  <input
                    required
                    value={customForm.namePrefix}
                    onChange={(e) => setCustomForm({ ...customForm, namePrefix: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">How Many Tents?</label>
                  <input
                    type="number"
                    min="1"
                    max="50"
                    value={customForm.count}
                    onChange={(e) => setCustomForm({ ...customForm, count: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Style</label>
                  <select
                    value={customForm.tentStyle}
                    onChange={(e) => setCustomForm({ ...customForm, tentStyle: e.target.value as any })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs"
                  >
                    <option value="couple">Couple Tent</option>
                    <option value="family">Family Tent</option>
                    <option value="group">Group Tent</option>
                    <option value="custom">Custom Tent</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Max Adults</label>
                  <input
                    type="number"
                    min="1"
                    value={customForm.adultCapacity}
                    onChange={(e) => setCustomForm({ ...customForm, adultCapacity: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-600 mb-1">Max Kids</label>
                  <input
                    type="number"
                    min="0"
                    value={customForm.childCapacity}
                    onChange={(e) => setCustomForm({ ...customForm, childCapacity: Number(e.target.value) })}
                    className="w-full px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs text-slate-700 pt-1">
                <input
                  type="checkbox"
                  checked={customForm.isTemporaryEventTent}
                  onChange={(e) => setCustomForm({ ...customForm, isTemporaryEventTent: e.target.checked })}
                />
                Mark as Temporary Event Tent (can be removed cleanly once event ends)
              </label>
              {customForm.isTemporaryEventTent && (
                <input
                  placeholder="Event Name (e.g. New Year Eve 2027)"
                  value={customForm.eventLabel}
                  onChange={(e) => setCustomForm({ ...customForm, eventLabel: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setCustomModalOpen(false)} className="px-4 py-2 rounded-lg border text-sm">
                  Cancel
                </button>
                <button type="submit" className="px-5 py-2 rounded-lg bg-[#F00018] text-white text-sm font-bold">
                  Add {customForm.count} Tent(s)
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
