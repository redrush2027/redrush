'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import { Package, QrCode, ArrowDownUp, AlertTriangle, Printer, X, Plus } from 'lucide-react';

export default function InventoryPage() {
  const { user, selectedPropertyId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const canViewInventory = hasPermission('inventory:view');
  const canCreateInventory = hasPermission('inventory:create');

  const [tab, setTab] = useState<'items' | 'po' | 'suppliers' | 'transfers' | 'recipes' | 'ledger' | 'scanner'>('items');
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [supplierForm, setSupplierForm] = useState({ name: '', contactPerson: '', phone: '', gstin: '' });
  const [poForm, setPoForm] = useState({ supplierId: '', itemId: '', quantity: 10, unitCost: 100, taxRatePercent: 5, notes: '' });
  const [transferForm, setTransferForm] = useState({ toPropertyId: '', itemId: '', quantity: 5, notes: '' });
  const [recipeForm, setRecipeForm] = useState({ productId: '', inventoryItemId: '', quantityRequired: 0.25, unit: 'kg' });
  const defaultPropId = selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';
  const [addOpen, setAddOpen] = useState(false);
  const [newItem, setNewItem] = useState({ name: '', sku: '', unit: 'pcs', purchasePrice: 100, openingStock: 10, minStock: 5 });
  const [qrModal, setQrModal] = useState<{ item: any; dataUrl: string } | null>(null);
  const [txItem, setTxItem] = useState<any>(null);
  const [txType, setTxType] = useState('purchase');
  const [txQty, setTxQty] = useState(5);
  const [txNotes, setTxNotes] = useState('');
  const [scanToken, setScanToken] = useState('');
  const [scanResult, setScanResult] = useState<any>(null);
  const [scanError, setScanError] = useState('');

  const { data: itemsData } = useQuery({
    queryKey: ['inventory-items', selectedPropertyId],
    queryFn: () => apiFetch(`/inventory/items?propertyId=${selectedPropertyId}`),
    enabled: canViewInventory,
  });

  const { data: ledgerData } = useQuery({
    queryKey: ['inventory-ledger', selectedPropertyId],
    queryFn: () => apiFetch(`/inventory/ledger?propertyId=${selectedPropertyId}`),
    enabled: canViewInventory,
  });

  const { data: suppliersData } = useQuery({
    queryKey: ['inventory-suppliers'],
    queryFn: () => apiFetch('/inventory/suppliers'),
    enabled: canViewInventory && (tab === 'suppliers' || tab === 'po'),
  });

  const { data: poData } = useQuery({
    queryKey: ['inventory-pos', selectedPropertyId],
    queryFn: () => apiFetch(`/inventory/purchase-orders?propertyId=${selectedPropertyId}`),
    enabled: canViewInventory && tab === 'po',
  });

  const { data: transfersData } = useQuery({
    queryKey: ['inventory-transfers'],
    queryFn: () => apiFetch('/inventory/transfers'),
    enabled: canViewInventory && tab === 'transfers',
  });

  const { data: recipesData } = useQuery({
    queryKey: ['inventory-recipes', selectedPropertyId],
    queryFn: () => apiFetch(`/inventory/recipes?propertyId=${selectedPropertyId}`),
    enabled: canViewInventory && tab === 'recipes',
  });

  const { data: posProductsData } = useQuery({
    queryKey: ['inventory-pos-products', selectedPropertyId],
    queryFn: () => apiFetch(`/pos/products?propertyId=${selectedPropertyId}`),
    enabled: canViewInventory && tab === 'recipes',
  });

  const createSupplierMut = useMutation({
    mutationFn: () => apiFetch('/inventory/suppliers', { method: 'POST', body: supplierForm }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-suppliers'] });
      setSupplierForm({ name: '', contactPerson: '', phone: '', gstin: '' });
      setErrorMsg('');
      setBanner('Supplier added to Store directory.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not add supplier'),
  });

  const createPoMut = useMutation({
    mutationFn: () =>
      apiFetch('/inventory/purchase-orders', {
        method: 'POST',
        body: {
          propertyId: defaultPropId,
          supplierId: poForm.supplierId,
          notes: poForm.notes,
          items: [{ itemId: poForm.itemId, quantity: Number(poForm.quantity), unitCost: Number(poForm.unitCost), taxRatePercent: Number(poForm.taxRatePercent) }],
        },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['inventory-pos'] });
      setPoForm((f) => ({ ...f, itemId: '', notes: '' }));
      setErrorMsg('');
      setBanner(`Purchase Order ${res.purchaseOrder.po_number} created.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not create PO'),
  });

  const receivePoMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/inventory/purchase-orders/${id}/receive`, { method: 'POST', body: {} }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['inventory-pos'] });
      qc.invalidateQueries({ queryKey: ['inventory-items'] });
      qc.invalidateQueries({ queryKey: ['inventory-ledger'] });
      qc.invalidateQueries({ queryKey: ['accounting-overview'] });
      setErrorMsg('');
      setBanner(`GRN Received! Stock updated & Vendor Bill ${res.vendorBill.expense_number} posted to Accounting AP.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'GRN receive failed'),
  });

  const createTransferMut = useMutation({
    mutationFn: () =>
      apiFetch('/inventory/transfers', {
        method: 'POST',
        body: { fromPropertyId: defaultPropId, toPropertyId: transferForm.toPropertyId, itemId: transferForm.itemId, quantity: Number(transferForm.quantity), notes: transferForm.notes },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-transfers'] });
      setTransferForm({ toPropertyId: '', itemId: '', quantity: 5, notes: '' });
      setErrorMsg('');
      setBanner('Inter-property stock transfer requested.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Transfer request failed'),
  });

  const approveTransferMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/inventory/transfers/${id}/approve`, { method: 'PATCH' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-transfers'] });
      qc.invalidateQueries({ queryKey: ['inventory-items'] });
      qc.invalidateQueries({ queryKey: ['inventory-ledger'] });
      setBanner('Stock transfer approved — source debited and destination property credited.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Transfer approval failed'),
  });

  const saveRecipeMut = useMutation({
    mutationFn: () => apiFetch('/inventory/recipes', { method: 'POST', body: recipeForm }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-recipes'] });
      setErrorMsg('');
      setBanner('Recipe / BOM ingredient link saved — POS sales will auto-deduct from store stock.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not save recipe'),
  });

  const deleteRecipeMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/inventory/recipes/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['inventory-recipes'] }),
  });

  const createItemMut = useMutation({
    mutationFn: () =>
      apiFetch('/inventory/items', {
        method: 'POST',
        body: {
          ...newItem,
          propertyId: selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-items'] });
      qc.invalidateQueries({ queryKey: ['inventory-ledger'] });
      setAddOpen(false);
      setNewItem({ name: '', sku: '', unit: 'pcs', purchasePrice: 100, openingStock: 10, minStock: 5 });
    },
  });

  const txMut = useMutation({
    mutationFn: (payload: any) => apiFetch('/inventory/transactions', { method: 'POST', body: payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['inventory-items'] });
      qc.invalidateQueries({ queryKey: ['inventory-ledger'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setTxItem(null);
      setTxNotes('');
    },
  });

  const openQrModal = async (item: any) => {
    const dataUrl = await QRCode.toDataURL(item.qr_token, {
      width: 240,
      margin: 2,
      color: { dark: '#050A32', light: '#FFFFFF' },
    });
    setQrModal({ item, dataUrl });
  };

  const lookupQr = async (e: React.FormEvent) => {
    e.preventDefault();
    setScanError('');
    setScanResult(null);
    try {
      const res = await apiFetch(`/inventory/qr/${encodeURIComponent(scanToken.trim())}`);
      setScanResult(res);
    } catch (err: any) {
      setScanError(err.message || 'QR token not found');
    }
  };

  if (!canViewInventory) {
    return (
      <AppShell>
        <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2 max-w-lg mx-auto mt-10">
          <Package className="w-8 h-8 text-[#F00018] mx-auto" />
          <h1 className="text-lg font-bold text-slate-900">Inventory Access Restricted</h1>
          <p className="text-sm text-slate-500">
            Your role does not include Inventory &amp; Store permissions. Contact an administrator if you need access.
          </p>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <Package className="w-6 h-6 text-[#F00018] shrink-0" /> Inventory &amp; Store Management
              </h1>
              <p className="text-sm text-slate-500">
                Whole-property stock control, QR labels, Suppliers, Purchase Orders &amp; GRN, Inter-Property Transfers, and Recipe BOM.
              </p>
            </div>
            {canCreateInventory && (
              <button
                onClick={() => setAddOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" /> Add Item (Auto QR)
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
            {[
              { id: 'items', label: 'Stock Master' },
              { id: 'po', label: 'PO & GRN' },
              { id: 'suppliers', label: 'Suppliers' },
              { id: 'transfers', label: 'Transfers' },
              { id: 'recipes', label: 'Recipe BOM' },
              { id: 'scanner', label: 'QR Lookup' },
              { id: 'ledger', label: 'Audit Ledger' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                  tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
            </div>
          </div>
        </div>

        {banner && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center justify-between">
            <span>{banner}</span>
            <button onClick={() => setBanner('')}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-800">{errorMsg}</div>
        )}

        {(itemsData?.lowStockCount || 0) > 0 && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <strong>{itemsData.lowStockCount}</strong> item(s) have reached or fallen below minimum stock level.
          </div>
        )}

        {tab === 'items' && (
          <>
            <div className="md:hidden space-y-3">
              {(itemsData?.items || []).map((item: any) => {
                const isLow = Number(item.current_stock) <= Number(item.min_stock);
                return (
                  <div key={item.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{item.name}</div>
                        <div className="text-[11px] font-mono text-slate-500">{item.sku} · {item.qr_token}</div>
                      </div>
                      <span className={`font-mono font-bold text-sm ${isLow ? 'text-[#F00018]' : 'text-emerald-700'}`}>
                        {Number(item.current_stock)} {item.unit}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>{item.property_name}</span>
                      <span>Min: {Number(item.min_stock)} · {formatINR(item.purchase_price)}</span>
                    </div>
                    <div className="flex gap-2 pt-2 border-t border-slate-100">
                      <button onClick={() => openQrModal(item)} className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl border border-slate-200 text-xs font-bold">
                        <QrCode className="w-3.5 h-3.5" /> QR Label
                      </button>
                      <button onClick={() => setTxItem(item)} className="flex-1 inline-flex items-center justify-center gap-1 py-2 rounded-xl bg-[#050A32] text-white text-xs font-bold">
                        <ArrowDownUp className="w-3.5 h-3.5" /> Stock In/Out
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Item &amp; SKU</th>
                  <th className="px-4 py-3">Property / Store</th>
                  <th className="px-4 py-3 text-right">In Stock</th>
                  <th className="px-4 py-3 text-right">Min Level</th>
                  <th className="px-4 py-3 text-right">Unit Cost</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(itemsData?.items || []).map((item: any) => {
                  const isLow = Number(item.current_stock) <= Number(item.min_stock);
                  return (
                    <tr key={item.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{item.name}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {item.sku} · QR: {item.qr_token}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>{item.property_name}</div>
                        <div className="text-slate-400">{item.location_name || 'Main Store'}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                        <span className={isLow ? 'text-[#F00018]' : 'text-emerald-700'}>
                          {Number(item.current_stock)} {item.unit}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-500">
                        {Number(item.min_stock)} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">
                        {formatINR(item.purchase_price)}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button
                          onClick={() => openQrModal(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold"
                        >
                          <QrCode className="w-3.5 h-3.5" /> QR Label
                        </button>
                        <button
                          onClick={() => setTxItem(item)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-semibold"
                        >
                          <ArrowDownUp className="w-3.5 h-3.5" /> Stock In/Out
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}

        {tab === 'po' && (
          <div className="grid lg:grid-cols-5 gap-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createPoMut.mutate();
              }}
              className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
            >
              <h2 className="font-bold text-slate-900 text-sm">Create Purchase Order (PO)</h2>
              <select required value={poForm.supplierId} onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                <option value="">Select Supplier *</option>
                {(suppliersData?.suppliers || []).map((s: any) => (
                  <option key={s.id} value={s.id}>{s.name} {s.gstin ? `(${s.gstin})` : ''}</option>
                ))}
              </select>
              <select required value={poForm.itemId} onChange={(e) => setPoForm({ ...poForm, itemId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                <option value="">Select Store Item *</option>
                {(itemsData?.items || []).map((it: any) => (
                  <option key={it.id} value={it.id}>{it.name} ({it.sku} · Stock: {Number(it.current_stock)})</option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div><label className="text-slate-500">Qty</label><input type="number" min="1" value={poForm.quantity} onChange={(e) => setPoForm({ ...poForm, quantity: Number(e.target.value) })} className="w-full px-2 py-2 rounded-lg border font-mono" /></div>
                <div><label className="text-slate-500">Unit Cost</label><input type="number" min="0" value={poForm.unitCost} onChange={(e) => setPoForm({ ...poForm, unitCost: Number(e.target.value) })} className="w-full px-2 py-2 rounded-lg border font-mono" /></div>
                <div><label className="text-slate-500">GST %</label><input type="number" min="0" value={poForm.taxRatePercent} onChange={(e) => setPoForm({ ...poForm, taxRatePercent: Number(e.target.value) })} className="w-full px-2 py-2 rounded-lg border font-mono" /></div>
              </div>
              <input placeholder="PO Notes (optional)" value={poForm.notes} onChange={(e) => setPoForm({ ...poForm, notes: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs" />
              <button type="submit" disabled={createPoMut.isPending} className="w-full py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold">
                Issue Purchase Order
              </button>
            </form>
            <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                  <tr><th className="p-3">PO #</th><th className="p-3">Supplier</th><th className="p-3">Status</th><th className="p-3 text-right">Total</th><th className="p-3 text-right">GRN</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(poData?.purchaseOrders || []).length === 0 ? (
                    <tr><td colSpan={5} className="p-8 text-center text-slate-400">No purchase orders created yet.</td></tr>
                  ) : (
                    poData.purchaseOrders.map((po: any) => (
                      <tr key={po.id}>
                        <td className="p-3 font-mono font-bold text-[#050A32]">{po.po_number}</td>
                        <td className="p-3 font-medium">{po.supplier_name}</td>
                        <td className="p-3"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${po.status === 'received' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>{po.status}</span></td>
                        <td className="p-3 text-right font-mono font-bold">{formatINR(po.total_amount)}</td>
                        <td className="p-3 text-right">
                          {po.status === 'ordered' && (
                            <button onClick={() => receivePoMut.mutate(po.id)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold">
                              Receive GRN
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

        {tab === 'suppliers' && (
          <div className="grid lg:grid-cols-5 gap-6">
            <form onSubmit={(e) => { e.preventDefault(); createSupplierMut.mutate(); }} className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="font-bold text-slate-900 text-sm">Add Store Supplier / Vendor</h2>
              <input required placeholder="Supplier Name *" value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <input placeholder="Contact Person" value={supplierForm.contactPerson} onChange={(e) => setSupplierForm({ ...supplierForm, contactPerson: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <input placeholder="Phone" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <input placeholder="GSTIN (optional)" value={supplierForm.gstin} onChange={(e) => setSupplierForm({ ...supplierForm, gstin: e.target.value })} className="w-full px-3 py-2 rounded-lg border font-mono text-xs" />
              <button type="submit" disabled={createSupplierMut.isPending} className="w-full py-2.5 rounded-xl bg-[#F00018] text-white text-xs font-bold">Save Supplier</button>
            </form>
            <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                  <tr><th className="p-3">Supplier</th><th className="p-3">Contact &amp; GSTIN</th><th className="p-3 text-right">POs</th><th className="p-3 text-right">Purchased</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(suppliersData?.suppliers || []).map((s: any) => (
                    <tr key={s.id}>
                      <td className="p-3 font-bold text-slate-900">{s.name}</td>
                      <td className="p-3 text-slate-500">{s.contact_person || '—'} · {s.phone || '—'} {s.gstin ? `· ${s.gstin}` : ''}</td>
                      <td className="p-3 text-right font-mono">{s.po_count ?? 0}</td>
                      <td className="p-3 text-right font-mono font-bold text-[#050A32]">{formatINR(s.total_purchased ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'transfers' && (
          <div className="grid lg:grid-cols-5 gap-6">
            <form onSubmit={(e) => { e.preventDefault(); createTransferMut.mutate(); }} className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="font-bold text-slate-900 text-sm">Inter-Property Stock Transfer</h2>
              <select required value={transferForm.toPropertyId} onChange={(e) => setTransferForm({ ...transferForm, toPropertyId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                <option value="">Destination Property *</option>
                {(user?.properties || []).filter((p) => p.id !== defaultPropId).map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.code})</option>
                ))}
              </select>
              <select required value={transferForm.itemId} onChange={(e) => setTransferForm({ ...transferForm, itemId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                <option value="">Select Item to Transfer *</option>
                {(itemsData?.items || []).map((it: any) => (
                  <option key={it.id} value={it.id}>{it.name} ({Number(it.current_stock)} {it.unit})</option>
                ))}
              </select>
              <input type="number" min="1" required value={transferForm.quantity} onChange={(e) => setTransferForm({ ...transferForm, quantity: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
              <button type="submit" disabled={createTransferMut.isPending} className="w-full py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-bold">Request Transfer</button>
            </form>
            <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                  <tr><th className="p-3">Transfer #</th><th className="p-3">Route</th><th className="p-3">Status</th><th className="p-3 text-right">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(transfersData?.transfers || []).map((tr: any) => (
                    <tr key={tr.id}>
                      <td className="p-3 font-mono font-bold text-[#050A32]">{tr.transfer_number}</td>
                      <td className="p-3">{tr.from_property_name} → {tr.to_property_name}</td>
                      <td className="p-3 uppercase font-bold text-[10px]">{tr.status}</td>
                      <td className="p-3 text-right">
                        {tr.status === 'pending' && (
                          <button onClick={() => approveTransferMut.mutate(tr.id)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold">Approve &amp; Move</button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'recipes' && (
          <div className="grid lg:grid-cols-5 gap-6">
            <form onSubmit={(e) => { e.preventDefault(); saveRecipeMut.mutate(); }} className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="font-bold text-slate-900 text-sm">Link POS Dish → Store Ingredient (BOM)</h2>
              <select required value={recipeForm.productId} onChange={(e) => setRecipeForm({ ...recipeForm, productId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                <option value="">Select POS Dish / Product *</option>
                {(posProductsData?.products || []).map((p: any) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.outlet_name})</option>
                ))}
              </select>
              <select required value={recipeForm.inventoryItemId} onChange={(e) => setRecipeForm({ ...recipeForm, inventoryItemId: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-xs">
                <option value="">Select Store Ingredient *</option>
                {(itemsData?.items || []).map((it: any) => (
                  <option key={it.id} value={it.id}>{it.name} ({it.unit})</option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input type="number" step="0.01" min="0.01" required value={recipeForm.quantityRequired} onChange={(e) => setRecipeForm({ ...recipeForm, quantityRequired: Number(e.target.value) })} className="px-3 py-2 rounded-lg border font-mono text-sm" />
                <input value={recipeForm.unit} onChange={(e) => setRecipeForm({ ...recipeForm, unit: e.target.value })} placeholder="unit (kg/pcs)" className="px-3 py-2 rounded-lg border text-sm" />
              </div>
              <button type="submit" disabled={saveRecipeMut.isPending} className="w-full py-2.5 rounded-xl bg-[#F00018] text-white text-xs font-bold">Save Recipe Link</button>
            </form>
            <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b text-left text-slate-500 uppercase">
                  <tr><th className="p-3">POS Dish</th><th className="p-3">Store Ingredient</th><th className="p-3 text-right">Qty / Serving</th><th className="p-3 text-right">Action</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(recipesData?.recipes || []).map((r: any) => (
                    <tr key={r.id}>
                      <td className="p-3 font-bold text-slate-900">{r.product_name}</td>
                      <td className="p-3">{r.ingredient_name} <span className="text-slate-400">({Number(r.current_stock)} left)</span></td>
                      <td className="p-3 text-right font-mono font-bold">{Number(r.quantity_required)} {r.unit}</td>
                      <td className="p-3 text-right"><button onClick={() => deleteRecipeMut.mutate(r.id)} className="text-red-600 hover:underline font-semibold">Remove</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'scanner' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 max-w-xl space-y-4">
            <h2 className="font-bold text-slate-900">Authenticated QR Code Lookup</h2>
            <p className="text-xs text-slate-500">
              Scan with a mobile barcode/QR scanner or paste an opaque item QR token (e.g. from Stock Master) to inspect live stock and audit history.
            </p>
            <form onSubmit={lookupQr} className="flex gap-2">
              <input
                value={scanToken}
                onChange={(e) => setScanToken(e.target.value)}
                placeholder="RR-QR-..."
                className="flex-1 px-3.5 py-2 rounded-lg border border-slate-300 font-mono text-sm"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-sm font-semibold">
                Lookup
              </button>
            </form>
            {scanError && <div className="text-xs text-red-600">{scanError}</div>}
            {scanResult?.item && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="font-bold text-slate-900">{scanResult.item.name}</div>
                <div className="text-xs font-mono text-slate-600">
                  SKU: {scanResult.item.sku} · Stock: {Number(scanResult.item.current_stock)} {scanResult.item.unit}
                </div>
                <button
                  onClick={() => setTxItem(scanResult.item)}
                  className="px-3 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-semibold"
                >
                  Record Stock Movement
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'ledger' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3 text-right">Delta</th>
                  <th className="px-4 py-3 text-right">Balance After</th>
                  <th className="px-4 py-3">Notes / User</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(ledgerData?.ledger || []).map((row: any) => (
                  <tr key={row.id}>
                    <td className="px-4 py-2.5 text-xs font-mono text-slate-500">
                      {new Date(row.created_at).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{row.item_name}</td>
                    <td className="px-4 py-2.5 text-xs uppercase font-semibold text-slate-600">{row.transaction_type}</td>
                    <td className={`px-4 py-2.5 text-right font-mono font-bold ${Number(row.quantity_delta) >= 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                      {Number(row.quantity_delta) >= 0 ? '+' : ''}{Number(row.quantity_delta)} {row.unit}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono">{Number(row.balance_after)} {row.unit}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{row.notes || '—'} ({row.user_name || 'System'})</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* F6: Add New Inventory Item Modal */}
      {addOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Add Inventory Item (Auto-Generates QR)</h3>
              <button onClick={() => setAddOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createItemMut.mutate();
              }}
              className="space-y-3"
            >
              <input required placeholder="Item Name *" value={newItem.name} onChange={(e) => setNewItem({ ...newItem, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="SKU (e.g. INV-010)" value={newItem.sku} onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono" />
                <input placeholder="Unit (pcs, kg, bottle)" value={newItem.unit} onChange={(e) => setNewItem({ ...newItem, unit: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input type="number" placeholder="Cost INR" value={newItem.purchasePrice} onChange={(e) => setNewItem({ ...newItem, purchasePrice: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono" />
                <input type="number" placeholder="Opening Qty" value={newItem.openingStock} onChange={(e) => setNewItem({ ...newItem, openingStock: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono" />
                <input type="number" placeholder="Min Stock" value={newItem.minStock} onChange={(e) => setNewItem({ ...newItem, minStock: Number(e.target.value) })} className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono" />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold">Save &amp; Generate QR</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable QR Label Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-sm w-full text-center space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <span className="text-xs font-bold uppercase text-slate-500">Inventory QR Label</span>
              <button onClick={() => setQrModal(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <img src={qrModal.dataUrl} alt={qrModal.item.qr_token} className="mx-auto border border-slate-200 rounded-xl p-2" />
            <div>
              <div className="font-bold text-slate-900">{qrModal.item.name}</div>
              <div className="text-xs font-mono text-slate-500 mt-0.5">{qrModal.item.qr_token}</div>
              <div className="text-[11px] text-slate-400">{qrModal.item.property_name}</div>
            </div>
            <button
              onClick={() => window.print()}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#050A32] text-white text-xs font-semibold"
            >
              <Printer className="w-4 h-4" /> Print QR Label
            </button>
          </div>
        </div>
      )}

      {/* Stock Movement Modal */}
      {txItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-slate-900">Stock Movement — {txItem.name}</h3>
              <button onClick={() => setTxItem(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Operation Type</label>
                <select
                  value={txType}
                  onChange={(e) => setTxType(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="purchase">Stock-In: Purchase</option>
                  <option value="adjustment_in">Stock-In: Adjustment Increase</option>
                  <option value="consumption">Stock-Out: Consumption</option>
                  <option value="wastage">Stock-Out: Wastage</option>
                  <option value="damage">Stock-Out: Damage</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Quantity ({txItem.unit})</label>
                <input
                  type="number"
                  min="1"
                  value={txQty}
                  onChange={(e) => setTxQty(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
                <input
                  value={txNotes}
                  onChange={(e) => setTxNotes(e.target.value)}
                  placeholder="PO number, kitchen issue, audit reason..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setTxItem(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-sm">
                Cancel
              </button>
              <button
                onClick={() =>
                  txMut.mutate({ itemId: txItem.id, transactionType: txType, quantity: txQty, notes: txNotes })
                }
                className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-sm font-semibold"
              >
                Post to Ledger
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
