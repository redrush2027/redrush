'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR, formatDate } from '@/lib/api';
import {
  BedDouble,
  Sparkles,
  Tag,
  Plus,
  X,
  Search,
  Building2,
  Wrench,
  Power,
  History,
  Pencil,
  CheckCircle2,
  AlertTriangle,
  Tent,
  ChevronRight,
  Trash2,
} from 'lucide-react';

export default function AccommodationManagementPage() {
  const { user, selectedPropertyId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const canViewPms = hasPermission('pms:view');
  const canCreatePms = hasPermission('pms:create');
  const canEditPms = hasPermission('pms:edit');

  const [tab, setTab] = useState<'categories' | 'units' | 'housekeeping' | 'rates'>(
    canViewPms ? 'categories' : 'housekeeping',
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'maintenance' | 'inactive'>('all');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Modals
  const [addRoomOpen, setAddRoomOpen] = useState(false);
  const [addRateOpen, setAddRateOpen] = useState(false);
  const [editUnit, setEditUnit] = useState<any>(null);
  const [historyUnitId, setHistoryUnitId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState<any>(null);

  const [roomForm, setRoomForm] = useState({
    categoryId: '',
    roomNumber: '',
    unitCode: '',
    name: '',
    floor: 'Ground',
    adultCapacity: 2,
    childCapacity: 2,
    notes: '',
  });
  const [rateForm, setRateForm] = useState({
    categoryId: '',
    name: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10),
    weekdayPrice: 5500,
    weekendPrice: 6800,
  });

  const { data: catData } = useQuery({
    queryKey: ['pms-categories', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/categories?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user),
  });

  const { data: roomsData } = useQuery({
    queryKey: ['rooms-list', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/rooms?propertyId=${selectedPropertyId}&includeInactive=true`),
    enabled: Boolean(user),
  });

  const { data: hkData } = useQuery({
    queryKey: ['housekeeping-tasks', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/housekeeping?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user),
  });

  const { data: ratesData } = useQuery({
    queryKey: ['pms-rates', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/rates?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user && canViewPms),
  });

  const { data: historyData, isLoading: historyLoading } = useQuery({
    queryKey: ['room-history', historyUnitId],
    queryFn: () => apiFetch(`/pms/rooms/${historyUnitId}/history`),
    enabled: Boolean(historyUnitId && canViewPms),
  });

  const categories = catData?.categories || [];
  const allRooms = roomsData?.rooms || [];

  const summary = useMemo(() => {
    const activeRooms = allRooms.filter((r: any) => r.is_active !== false);
    return {
      totalCategories: categories.length,
      totalUnits: activeRooms.length,
      available: activeRooms.filter((r: any) => r.operational_status === 'available').length,
      occupied: activeRooms.filter((r: any) => r.operational_status === 'occupied').length,
      maintenance: activeRooms.filter((r: any) => ['maintenance', 'out_of_service'].includes(r.operational_status)).length,
      inactive: allRooms.filter((r: any) => r.is_active === false || r.operational_status === 'inactive').length,
    };
  }, [categories, allRooms]);

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories.filter((c: any) => {
      if (!q) return true;
      return (
        c.name?.toLowerCase().includes(q) ||
        c.internal_name?.toLowerCase().includes(q) ||
        (c.unit_names || []).some((u: string) => u.toLowerCase().includes(q))
      );
    });
  }, [categories, search]);

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allRooms.filter((r: any) => {
      if (selectedCategoryId && r.category_id !== selectedCategoryId) return false;
      if (statusFilter === 'active' && r.is_active === false) return false;
      if (statusFilter === 'inactive' && r.is_active !== false) return false;
      if (statusFilter === 'maintenance' && !['maintenance', 'out_of_service'].includes(r.operational_status))
        return false;
      if (q) {
        return (
          r.name?.toLowerCase().includes(q) ||
          r.room_number?.toLowerCase().includes(q) ||
          r.unit_code?.toLowerCase().includes(q) ||
          r.category_name?.toLowerCase().includes(q) ||
          r.internal_category_name?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allRooms, selectedCategoryId, statusFilter, search]);

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['pms-categories'] });
    qc.invalidateQueries({ queryKey: ['rooms-list'] });
    qc.invalidateQueries({ queryKey: ['visual-board'] });
    qc.invalidateQueries({ queryKey: ['housekeeping-tasks'] });
  };

  const createRoomMut = useMutation({
    mutationFn: () => {
      const cat = categories.find((c: any) => c.id === roomForm.categoryId);
      return apiFetch('/pms/rooms', {
        method: 'POST',
        body: {
          ...roomForm,
          roomNumber: roomForm.roomNumber || roomForm.name,
          propertyId: cat?.property_id || (selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id),
        },
      });
    },
    onSuccess: (res: any) => {
      invalidateAll();
      setAddRoomOpen(false);
      setRoomForm({ categoryId: '', roomNumber: '', unitCode: '', name: '', floor: 'Ground', adultCapacity: 2, childCapacity: 2, notes: '' });
      setBanner({ type: 'ok', text: `Unit "${res.room?.name}" created successfully.` });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not add unit' }),
  });

  const updateRoomMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      apiFetch(`/pms/rooms/${id}`, { method: 'PATCH', body: payload }),
    onSuccess: (res: any) => {
      invalidateAll();
      setEditUnit(null);
      setBanner({ type: 'ok', text: `Unit "${res.room?.name}" updated.` });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Failed to update unit' }),
  });

  const deleteRoomMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/pms/rooms/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidateAll();
      setBanner({ type: 'ok', text: 'Unit removed cleanly.' });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Unit has booking history — deactivate instead.' }),
  });

  const updateCategoryMut = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: any }) =>
      apiFetch(`/pms/categories/${id}`, { method: 'PATCH', body: payload }),
    onSuccess: () => {
      invalidateAll();
      setEditCategory(null);
      setBanner({ type: 'ok', text: 'Accommodation category updated.' });
    },
    onError: (err: any) => setBanner({ type: 'err', text: err.message || 'Could not update category' }),
  });

  const createRateMut = useMutation({
    mutationFn: () => {
      const cat = categories.find((c: any) => c.id === rateForm.categoryId);
      return apiFetch('/pms/rates', {
        method: 'POST',
        body: {
          ...rateForm,
          propertyId: cat?.property_id || (selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id),
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pms-rates'] });
      setAddRateOpen(false);
      setBanner({ type: 'ok', text: 'Rate plan rule created.' });
    },
  });

  const updateHkMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/pms/housekeeping/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => invalidateAll(),
  });

  const selectedCategoryObj = categories.find((c: any) => c.id === selectedCategoryId);

  return (
    <AppShell>
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Building2 className="w-6 h-6 text-[#F00018]" /> Accommodation Management
            </h1>
            <p className="text-sm text-slate-500">
              Red Rush river-named categories, individual units, standalone properties, housekeeping &amp; tariffs — preserving original internal references.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCreatePms && (tab === 'categories' || tab === 'units') && (
              <button
                onClick={() => {
                  setRoomForm((f) => ({
                    ...f,
                    categoryId: selectedCategoryId || f.categoryId || categories?.[0]?.id || '',
                  }));
                  setAddRoomOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Add Unit / Tent
              </button>
            )}
            {tab === 'rates' && canCreatePms && (
              <button
                onClick={() => {
                  setRateForm((f) => ({ ...f, categoryId: f.categoryId || categories?.[0]?.id || '' }));
                  setAddRateOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> Add Rate Rule
              </button>
            )}
            <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
              {[
                ...(canViewPms ? [{ id: 'categories', label: 'Categories', icon: Building2 }] : []),
                { id: 'units', label: 'Individual Units', icon: BedDouble },
                { id: 'housekeeping', label: 'Housekeeping', icon: Sparkles },
                ...(canViewPms ? [{ id: 'rates', label: 'Rate Plans', icon: Tag }] : []),
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id as any)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                      tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {banner && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 ${
              banner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-900'
            }`}
          >
            <span className="flex items-center gap-2">
              {banner.type === 'ok' ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {banner.text}
            </span>
            <button onClick={() => setBanner(null)}><X className="w-4 h-4" /></button>
          </div>
        )}

        {/* 6 Dashboard Summary Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: 'Categories', value: summary.totalCategories, color: 'text-[#050A32]' },
            { label: 'Total Active Units', value: summary.totalUnits, color: 'text-[#050A32]' },
            { label: 'Available', value: summary.available, color: 'text-emerald-700' },
            { label: 'Occupied', value: summary.occupied, color: 'text-blue-700' },
            { label: 'Maintenance', value: summary.maintenance, color: 'text-amber-700' },
            { label: 'Inactive', value: summary.inactive, color: 'text-slate-500' },
          ].map((c) => (
            <div key={c.label} className="bg-white rounded-2xl border border-slate-200 p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{c.label}</div>
              <div className={`text-2xl font-bold font-mono mt-1 ${c.color}`}>{c.value}</div>
            </div>
          ))}
        </div>

        {/* Search & Filter Bar */}
        {(tab === 'categories' || tab === 'units') && (
          <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search river name, internal category (e.g. Hilltop), or unit code..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            {tab === 'units' && (
              <div className="flex flex-wrap items-center gap-2">
                {selectedCategoryObj && (
                  <button
                    onClick={() => setSelectedCategoryId(null)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-semibold"
                  >
                    {selectedCategoryObj.name} ({selectedCategoryObj.internal_name}) <X className="w-3 h-3" />
                  </button>
                )}
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as any)}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold"
                >
                  <option value="all">All Statuses</option>
                  <option value="active">Active Only</option>
                  <option value="maintenance">Under Maintenance</option>
                  <option value="inactive">Inactive / Archived</option>
                </select>
              </div>
            )}
          </div>
        )}

        {/* TAB 1: Accommodation Category Listing */}
        {tab === 'categories' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Guest-Facing Name</th>
                  <th className="px-4 py-3">Internal Category</th>
                  <th className="px-4 py-3 text-center">Units</th>
                  <th className="px-4 py-3 text-center">Available</th>
                  <th className="px-4 py-3 text-center">Occupied</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCategories.map((cat: any) => {
                  const unitPreview =
                    cat.is_pending_inventory && cat.active_unit_count === 0
                      ? 'Pending confirmation — add tents when ready'
                      : cat.is_standalone
                        ? `Standalone: ${cat.unit_names?.[0] || cat.name}`
                        : (cat.unit_names || []).length > 6
                          ? `${cat.unit_names[0]} – ${cat.unit_names[cat.unit_names.length - 1]}`
                          : (cat.unit_names || []).join(', ');
                  return (
                    <tr key={cat.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {cat.accommodation_type === 'tent' ? (
                            <Tent className="w-4 h-4 text-[#F00018] shrink-0" />
                          ) : (
                            <BedDouble className="w-4 h-4 text-[#050A32] shrink-0" />
                          )}
                          <div>
                            <div className="font-bold text-slate-900 flex items-center gap-1.5">
                              {cat.name}
                              {cat.is_standalone && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-semibold">
                                  Standalone
                                </span>
                              )}
                              {cat.is_pending_inventory && cat.active_unit_count === 0 && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 font-semibold">
                                  Pending
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">{unitPreview}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-medium text-slate-700">{cat.internal_name}</span>
                        <div className="text-[11px] text-slate-400">{cat.property_name}</div>
                      </td>
                      <td className="px-4 py-3 text-center font-mono font-bold text-[#050A32]">
                        {cat.is_pending_inventory && cat.active_unit_count === 0 ? '—' : cat.active_unit_count}
                      </td>
                      <td className="px-4 py-3 text-center font-mono font-bold text-emerald-700">
                        {cat.available_count}
                      </td>
                      <td className="px-4 py-3 text-center font-mono font-bold text-blue-700">
                        {cat.occupied_count}
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold capitalize ${
                            cat.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {cat.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                        <button
                          onClick={() => {
                            setSelectedCategoryId(cat.id);
                            setTab('units');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-semibold"
                        >
                          Open Units <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                        {canEditPms && (
                          <button
                            onClick={() =>
                              setEditCategory({
                                id: cat.id,
                                name: cat.name,
                                internalName: cat.internal_name,
                                basePrice: Number(cat.base_price || 0),
                                description: cat.description || '',
                                location: cat.location || '',
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-semibold"
                            title="Edit Category & Tariff"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 2: Individual Unit Management */}
        {tab === 'units' && (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredRooms.length === 0 ? (
              <div className="sm:col-span-2 lg:col-span-3 bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-2">
                <Tent className="w-8 h-8 text-amber-500 mx-auto" />
                <div className="font-bold text-slate-900">No individual units configured here yet</div>
                <p className="text-xs text-slate-500">
                  {selectedCategoryObj?.is_pending_inventory
                    ? `"${selectedCategoryObj.name}" (${selectedCategoryObj.internal_name}) is awaiting tent count confirmation. Use "Add Unit / Tent" when confirmed.`
                    : 'Try clearing your search or status filter.'}
                </p>
              </div>
            ) : (
              filteredRooms.map((rm: any) => {
                const inactive = rm.is_active === false || rm.operational_status === 'inactive';
                const inMaint = ['maintenance', 'out_of_service'].includes(rm.operational_status);
                return (
                  <div
                    key={rm.id}
                    className={`bg-white rounded-2xl border p-4 space-y-3 ${
                      inactive ? 'border-slate-200 opacity-65' : inMaint ? 'border-amber-300 bg-amber-50/20' : 'border-slate-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-mono font-semibold text-[#F00018]">{rm.unit_code}</div>
                        <h3 className="font-bold text-base text-slate-900">{rm.name}</h3>
                        <p className="text-xs text-slate-500">
                          {rm.category_name} · <span className="italic">{rm.internal_category_name}</span>
                        </p>
                        <p className="text-[11px] text-slate-400 mt-0.5">
                          Capacity: {rm.adult_capacity}A + {rm.child_capacity}C · {rm.property_code}
                        </p>
                      </div>
                      {canViewPms && rm.base_price !== undefined && (
                        <span className="font-mono text-sm font-bold text-[#050A32]">{formatINR(rm.base_price)}</span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold capitalize ${
                          rm.operational_status === 'occupied'
                            ? 'bg-blue-50 text-blue-700'
                            : inMaint
                              ? 'bg-amber-100 text-amber-800'
                              : inactive
                                ? 'bg-slate-200 text-slate-600'
                                : 'bg-emerald-50 text-emerald-700'
                        }`}
                      >
                        {rm.operational_status.replace(/_/g, ' ')}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold capitalize ${
                          rm.housekeeping_status === 'dirty'
                            ? 'bg-red-50 text-red-700'
                            : rm.housekeeping_status === 'clean' || rm.housekeeping_status === 'inspected'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        HK: {rm.housekeeping_status.replace(/_/g, ' ')}
                      </span>
                    </div>

                    {canEditPms && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <button
                          onClick={() =>
                            setEditUnit({
                              id: rm.id,
                              name: rm.name,
                              roomNumber: rm.room_number,
                              unitCode: rm.unit_code,
                              adultCapacity: rm.adult_capacity,
                              childCapacity: rm.child_capacity,
                              operationalStatus: rm.operational_status,
                              notes: rm.notes || '',
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          onClick={() =>
                            updateRoomMut.mutate({
                              id: rm.id,
                              payload: { operationalStatus: inMaint ? 'available' : 'maintenance' },
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-200 bg-amber-50/70 hover:bg-amber-100 text-[11px] font-semibold text-amber-900"
                        >
                          <Wrench className="w-3 h-3" /> {inMaint ? 'End Maint.' : 'Maint.'}
                        </button>
                        <button
                          onClick={() => {
                            const msg = inactive
                              ? `Reactivate "${rm.name}" for booking?`
                              : `Deactivate "${rm.name}"? Historical bookings remain preserved.`;
                            if (window.confirm(msg)) {
                              updateRoomMut.mutate({ id: rm.id, payload: { isActive: inactive } });
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                        >
                          <Power className="w-3 h-3" /> {inactive ? 'Activate' : 'Deactivate'}
                        </button>
                        {canViewPms && (
                          <button
                            onClick={() => setHistoryUnitId(rm.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-[#050A32]"
                          >
                            <History className="w-3 h-3" /> History
                          </button>
                        )}
                        {Number(rm.booking_count || 0) === 0 && (
                          <button
                            onClick={() => {
                              if (window.confirm(`Permanently delete unused unit "${rm.name}"?`)) {
                                deleteRoomMut.mutate(rm.id);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-red-700 hover:bg-red-50 ml-auto"
                            title="Delete unit (only allowed with zero booking history)"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: Housekeeping */}
        {tab === 'housekeeping' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Unit</th>
                  <th className="px-4 py-3">Task</th>
                  <th className="px-4 py-3">Assigned Staff</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Update Workflow</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(hkData?.tasks || []).map((t: any) => (
                  <tr key={t.id}>
                    <td className="px-4 py-3 font-mono font-bold text-[#050A32]">
                      {t.room_number}
                      <div className="text-[11px] font-sans font-normal text-slate-500">{t.property_name}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium capitalize">{t.task_type.replace('_', ' ')}</div>
                      <div className="text-xs text-slate-500">{t.notes}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{t.assigned_employee_name || 'Unassigned'}</td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 capitalize">
                        {t.status.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <select
                        value={t.status}
                        onChange={(e) => updateHkMut.mutate({ id: t.id, status: e.target.value })}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-medium"
                      >
                        <option value="dirty">Dirty</option>
                        <option value="cleaning_assigned">Cleaning Assigned</option>
                        <option value="cleaning_in_progress">In Progress</option>
                        <option value="clean">Clean</option>
                        <option value="inspected">Inspected</option>
                        <option value="maintenance_required">Maintenance Required</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TAB 4: Rate Plans */}
        {tab === 'rates' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Rate Rule</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Effective Dates</th>
                  <th className="px-4 py-3 text-right">Weekday</th>
                  <th className="px-4 py-3 text-right">Weekend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(ratesData?.rates || []).map((rt: any) => (
                  <tr key={rt.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{rt.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{rt.category_name}</td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-600">
                      {formatDate(rt.start_date)} → {formatDate(rt.end_date)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatINR(rt.weekday_price)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#050A32]">
                      {formatINR(rt.weekend_price)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add Unit / Tent Modal */}
      {addRoomOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Add Accommodation Unit / Tent</h3>
              <button onClick={() => setAddRoomOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createRoomMut.mutate();
              }}
              className="space-y-3"
            >
              <select
                required
                value={roomForm.categoryId}
                onChange={(e) => setRoomForm({ ...roomForm, categoryId: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                <option value="">Select Accommodation Category *</option>
                {categories.map((c: any) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.internal_name}){c.is_pending_inventory ? ' — Pending' : ''}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Display Name (e.g. Tungabhadra 01) *"
                value={roomForm.name}
                onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value, roomNumber: roomForm.roomNumber || e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  required
                  placeholder="Room/Unit Label *"
                  value={roomForm.roomNumber}
                  onChange={(e) => setRoomForm({ ...roomForm, roomNumber: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
                <input
                  placeholder="Unique Code (optional)"
                  value={roomForm.unitCode}
                  onChange={(e) => setRoomForm({ ...roomForm, unitCode: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  placeholder="Adults"
                  value={roomForm.adultCapacity}
                  onChange={(e) => setRoomForm({ ...roomForm, adultCapacity: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Children"
                  value={roomForm.childCapacity}
                  onChange={(e) => setRoomForm({ ...roomForm, childCapacity: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <textarea
                placeholder="Notes (optional)"
                value={roomForm.notes}
                onChange={(e) => setRoomForm({ ...roomForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                rows={2}
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddRoomOpen(false)} className="px-4 py-2 rounded-lg border text-xs">
                  Cancel
                </button>
                <button type="submit" disabled={createRoomMut.isPending} className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">
                  {createRoomMut.isPending ? 'Saving...' : 'Create Unit'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Unit Modal */}
      {editUnit && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Edit Unit — {editUnit.name}</h3>
              <button onClick={() => setEditUnit(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateRoomMut.mutate({ id: editUnit.id, payload: editUnit });
              }}
              className="space-y-3 text-sm"
            >
              <input value={editUnit.name} onChange={(e) => setEditUnit({ ...editUnit, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300" placeholder="Unit Display Name" />
              <input value={editUnit.unitCode} onChange={(e) => setEditUnit({ ...editUnit, unitCode: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono" placeholder="Unit Code" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" min={1} value={editUnit.adultCapacity} onChange={(e) => setEditUnit({ ...editUnit, adultCapacity: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300" />
                <input type="number" min={0} value={editUnit.childCapacity} onChange={(e) => setEditUnit({ ...editUnit, childCapacity: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300" />
              </div>
              <select value={editUnit.operationalStatus} onChange={(e) => setEditUnit({ ...editUnit, operationalStatus: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300">
                <option value="available">Available</option>
                <option value="occupied">Occupied</option>
                <option value="maintenance">Under Maintenance</option>
                <option value="out_of_service">Out of Service</option>
              </select>
              <textarea value={editUnit.notes} onChange={(e) => setEditUnit({ ...editUnit, notes: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" rows={2} placeholder="Operational notes..." />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditUnit(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">Save Changes</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Category Modal */}
      {editCategory && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Edit Category — {editCategory.name}</h3>
              <button onClick={() => setEditCategory(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                updateCategoryMut.mutate({ id: editCategory.id, payload: editCategory });
              }}
              className="space-y-3 text-sm"
            >
              <div>
                <label className="text-xs font-semibold text-slate-600">Guest-Facing River Name</label>
                <input value={editCategory.name} onChange={(e) => setEditCategory({ ...editCategory, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 mt-1" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Internal Category Reference</label>
                <input value={editCategory.internalName} onChange={(e) => setEditCategory({ ...editCategory, internalName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 mt-1" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Base Nightly Tariff (INR)</label>
                <input type="number" min={0} value={editCategory.basePrice} onChange={(e) => setEditCategory({ ...editCategory, basePrice: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono mt-1" />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600">Location</label>
                <input value={editCategory.location} onChange={(e) => setEditCategory({ ...editCategory, location: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 mt-1" />
              </div>
              <textarea value={editCategory.description} onChange={(e) => setEditCategory({ ...editCategory, description: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" rows={2} placeholder="Guest-facing description..." />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditCategory(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">Save Category</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Unit Booking History Modal */}
      {historyUnitId && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-2xl w-full space-y-4 shadow-xl max-h-[80vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <div>
                <h3 className="font-bold text-slate-900">Booking History — {historyData?.room?.name || 'Unit'}</h3>
                <p className="text-xs text-slate-500">
                  {historyData?.room?.category_name} ({historyData?.room?.internal_category_name})
                </p>
              </div>
              <button onClick={() => setHistoryUnitId(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            {historyLoading ? (
              <p className="text-xs text-slate-500 py-6 text-center">Loading booking history...</p>
            ) : (historyData?.history || []).length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">No reservations recorded for this unit yet.</p>
            ) : (
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                  <tr>
                    <th className="px-3 py-2">Ref</th>
                    <th className="px-3 py-2">Guest</th>
                    <th className="px-3 py-2">Dates</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(historyData?.history || []).map((h: any) => (
                    <tr key={h.id}>
                      <td className="px-3 py-2 font-mono font-bold text-[#050A32]">{h.booking_reference}</td>
                      <td className="px-3 py-2">{h.guest_name}</td>
                      <td className="px-3 py-2 font-mono">{formatDate(h.check_in_date)} → {formatDate(h.check_out_date)}</td>
                      <td className="px-3 py-2 capitalize">{h.status}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatINR(h.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Add Rate Rule Modal */}
      {addRateOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Add Seasonal / Weekend Rate Rule</h3>
              <button onClick={() => setAddRateOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createRateMut.mutate();
              }}
              className="space-y-3"
            >
              <select required value={rateForm.categoryId} onChange={(e) => setRateForm({ ...rateForm, categoryId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                <option value="">Select Category *</option>
                {categories.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name} ({c.internal_name})</option>
                ))}
              </select>
              <input required placeholder="Rule Name (e.g. Weekend Surge)" value={rateForm.name} onChange={(e) => setRateForm({ ...rateForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input type="date" value={rateForm.startDate} onChange={(e) => setRateForm({ ...rateForm, startDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
                <input type="date" value={rateForm.endDate} onChange={(e) => setRateForm({ ...rateForm, endDate: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" required placeholder="Weekday INR" value={rateForm.weekdayPrice} onChange={(e) => setRateForm({ ...rateForm, weekdayPrice: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
                <input type="number" required placeholder="Weekend INR" value={rateForm.weekendPrice} onChange={(e) => setRateForm({ ...rateForm, weekendPrice: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddRateOpen(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" disabled={createRateMut.isPending} className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">
                  {createRateMut.isPending ? 'Saving...' : 'Save Rate Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
