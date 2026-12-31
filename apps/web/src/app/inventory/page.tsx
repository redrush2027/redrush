'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import { Package, QrCode, ArrowDownUp, AlertTriangle, Printer, X, Plus } from 'lucide-react';

export default function InventoryPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();

  const [tab, setTab] = useState<'items' | 'ledger' | 'scanner'>('items');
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
  });

  const { data: ledgerData } = useQuery({
    queryKey: ['inventory-ledger', selectedPropertyId],
    queryFn: () => apiFetch(`/inventory/ledger?propertyId=${selectedPropertyId}`),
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

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <Package className="w-6 h-6 text-[#F00018]" /> Inventory &amp; QR Stock Management
            </h1>
            <p className="text-sm text-slate-500">
              Unique opaque QR codes, printable labels, atomic stock movements, and immutable audit ledger.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
            >
              <Plus className="w-4 h-4" /> Add Item (Auto QR)
            </button>
            <div className="flex gap-1 bg-white p-1 rounded-xl border border-slate-200">
            {[
              { id: 'items', label: 'Stock Master' },
              { id: 'scanner', label: 'QR Lookup' },
              { id: 'ledger', label: 'Audit Ledger' },
            ].map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id as any)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold ${
                  tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
            </div>
          </div>
        </div>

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
