'use client';

import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR } from '@/lib/api';
import { calculateInvoiceTotals, formatMoney } from '@rentcot/shared';
import { ShoppingBag, Plus, Minus, Trash2, Printer, CheckCircle2, Receipt, Utensils, X } from 'lucide-react';

interface CartItem {
  product: any;
  quantity: number;
}

export default function PosPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();

  const [selectedOutletId, setSelectedOutletId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [orderType, setOrderType] = useState<'dine_in' | 'takeaway' | 'room_service' | 'activity_counter'>('dine_in');
  const [tableId, setTableId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [reservationId, setReservationId] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [discountAmount, setDiscountAmount] = useState(0);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [activeTabOrderId, setActiveTabOrderId] = useState<string | null>(null);
  const [settleTableOrder, setSettleTableOrder] = useState<any>(null);
  const [settleMethod, setSettleMethod] = useState('upi');
  const [settleReservationId, setSettleReservationId] = useState('');
  const [lastOrderResult, setLastOrderResult] = useState<any>(null);
  const [viewInvoiceId, setViewInvoiceId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundAmt, setRefundAmt] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [shiftModal, setShiftModal] = useState<'open' | 'movement' | 'close' | null>(null);
  const [openingFloat, setOpeningFloat] = useState(2000);
  const [movType, setMovType] = useState<'cash_in' | 'cash_out' | 'petty_cash' | 'safe_drop'>('petty_cash');
  const [movAmt, setMovAmt] = useState(0);
  const [movReason, setMovReason] = useState('');
  const [actualCashCount, setActualCashCount] = useState(0);
  const [closingNotes, setClosingNotes] = useState('');
  const [shiftBanner, setShiftBanner] = useState('');

  const defaultPropId =
    selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const { data: shiftsData } = useQuery({
    queryKey: ['pos-shifts', selectedPropertyId],
    queryFn: () => apiFetch(`/pos/shifts?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user),
  });

  const activeShift = shiftsData?.activeShift || null;

  const openShiftMut = useMutation({
    mutationFn: () =>
      apiFetch('/pos/shifts/open', {
        method: 'POST',
        body: { propertyId: defaultPropId, openingFloat: Number(openingFloat || 0) },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['pos-shifts'] });
      setShiftModal(null);
      setErrorMsg('');
      setShiftBanner(`Cashier shift ${res.shift.shift_code} opened with float ${formatINR(res.shift.opening_float)}.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not open shift'),
  });

  const drawerMovMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pos/shifts/${activeShift.id}/movement`, {
        method: 'POST',
        body: { movementType: movType, amount: Number(movAmt), reason: movReason },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pos-shifts'] });
      setShiftModal(null);
      setMovAmt(0);
      setMovReason('');
      setErrorMsg('');
      setShiftBanner('Cash drawer movement recorded.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to record movement'),
  });

  const closeShiftMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pos/shifts/${activeShift.id}/close`, {
        method: 'POST',
        body: { actualCash: Number(actualCashCount), closingNotes },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['pos-shifts'] });
      setShiftModal(null);
      setClosingNotes('');
      setErrorMsg('');
      setShiftBanner(
        `Shift ${res.shift.shift_code} closed · Expected ${formatINR(res.shift.expected_cash)} · Actual ${formatINR(res.shift.actual_cash)} · Variance ${formatINR(res.shift.variance)}.`,
      );
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to close shift'),
  });

  const { data: invoiceDetail } = useQuery({
    queryKey: ['pos-invoice-detail', viewInvoiceId],
    queryFn: () => apiFetch(`/pos/invoices/${viewInvoiceId}`),
    enabled: Boolean(viewInvoiceId),
  });

  const refundMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pos/invoices/${viewInvoiceId}/refund`, {
        method: 'POST',
        body: { amount: refundAmt, method: 'upi', reason: refundReason || 'Guest refund adjustment' },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pos-invoices'] });
      qc.invalidateQueries({ queryKey: ['pos-invoice-detail', viewInvoiceId] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      setRefundAmt(0);
      setRefundReason('');
    },
    onError: (e: any) => setErrorMsg(e.message),
  });

  const { data: outletsData } = useQuery({
    queryKey: ['pos-outlets', selectedPropertyId],
    queryFn: () => apiFetch(`/pos/outlets?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user),
  });

  const { data: productsData } = useQuery({
    queryKey: ['pos-products', selectedPropertyId, selectedOutletId],
    queryFn: () =>
      apiFetch(`/pos/products?propertyId=${selectedPropertyId}&outletId=${selectedOutletId}`),
    enabled: Boolean(user),
  });

  const { data: inHouseData } = useQuery({
    queryKey: ['pos-inhouse', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/reservations?propertyId=${selectedPropertyId}&status=checked_in`),
    enabled: Boolean(user),
  });

  const { data: invoicesData } = useQuery({
    queryKey: ['pos-invoices', selectedPropertyId],
    queryFn: () => apiFetch(`/pos/invoices?propertyId=${selectedPropertyId}`),
    enabled: Boolean(user),
  });

  const createOrderMut = useMutation({
    mutationFn: (payload: any) => apiFetch('/pos/orders', { method: 'POST', body: payload }),
    onSuccess: (res) => {
      setLastOrderResult(res);
      setCart([]);
      setCustomerName('');
      setDiscountAmount(0);
      setActiveTabOrderId(null);
      setErrorMsg('');
      qc.invalidateQueries({ queryKey: ['pos-outlets'] });
      qc.invalidateQueries({ queryKey: ['pos-invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      qc.invalidateQueries({ queryKey: ['kot-orders'] });
      qc.invalidateQueries({ queryKey: ['front-desk-res'] });
      qc.invalidateQueries({ queryKey: ['guest-folio'] });
    },
    onError: (err: any) => setErrorMsg(err.message || 'Order failed'),
  });

  const addItemsMut = useMutation({
    mutationFn: ({ orderId, items }: { orderId: string; items: Array<{ productId: string; quantity: number }> }) =>
      apiFetch(`/pos/orders/${orderId}/items`, { method: 'POST', body: { items } }),
    onSuccess: (res: any) => {
      setLastOrderResult(res);
      setCart([]);
      setActiveTabOrderId(null);
      setErrorMsg('');
      qc.invalidateQueries({ queryKey: ['pos-outlets'] });
      qc.invalidateQueries({ queryKey: ['pos-invoices'] });
      qc.invalidateQueries({ queryKey: ['kot-orders'] });
    },
    onError: (err: any) => setErrorMsg(err.message || 'Failed to add items to open tab'),
  });

  const settleOrderMut = useMutation({
    mutationFn: () =>
      apiFetch(`/pos/orders/${settleTableOrder.active_order_id}/settle`, {
        method: 'POST',
        body:
          settleMethod === 'room_charge'
            ? { postToRoomFolio: true, reservationId: settleReservationId }
            : { payments: [{ amount: Number(settleTableOrder.active_order_total), method: settleMethod }] },
      }),
    onSuccess: (res: any) => {
      setLastOrderResult(res);
      setSettleTableOrder(null);
      setSettleReservationId('');
      setErrorMsg('');
      qc.invalidateQueries({ queryKey: ['pos-outlets'] });
      qc.invalidateQueries({ queryKey: ['pos-invoices'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
      qc.invalidateQueries({ queryKey: ['front-desk-res'] });
      qc.invalidateQueries({ queryKey: ['guest-folio'] });
    },
    onError: (err: any) => setErrorMsg(err.message || 'Failed to settle table tab'),
  });

  const products = productsData?.products || [];
  const categories = productsData?.categories || [];
  const outlets = outletsData?.outlets || [];
  const tables = outletsData?.tables || [];
  const inHouseStays = inHouseData?.reservations || [];

  const filteredProducts = useMemo(() => {
    return products.filter((p: any) => {
      if (selectedCategory !== 'all' && p.category_id !== selectedCategory) return false;
      if (search && !p.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    });
  }, [products, selectedCategory, search]);

  const addToCart = (product: any) => {
    setErrorMsg('');
    if (cart.length > 0 && cart[0].product.property_id !== product.property_id) {
      setErrorMsg('Cannot mix items from different properties in the same order. Please settle or clear the current cart first.');
      return;
    }
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = { ...copy[idx], quantity: copy[idx].quantity + 1 };
        return copy;
      }
      return [...prev, { product, quantity: 1 }];
    });
  };

  const updateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.product.id === productId ? { ...i, quantity: i.quantity + delta } : i))
        .filter((i) => i.quantity > 0),
    );
  };

  const cartSummary = useMemo(() => {
    if (cart.length === 0) {
      return { subtotal: 0, tax: 0, serviceCharge: 0, serviceChargePercent: 0, net: 0 };
    }
    const firstOutlet = outlets.find((o: any) => o.id === cart[0].product.outlet_id);
    const serviceChargePercent = Number(firstOutlet?.service_charge_percent || 0);
    const totals = calculateInvoiceTotals(
      cart.map((item) => ({
        quantity: item.quantity,
        unitPrice: item.product.selling_price,
        taxRatePercent: Number(item.product.tax_rate_percent || 5),
      })),
      discountAmount || 0,
      serviceChargePercent,
    );
    return {
      subtotal: Number(formatMoney(totals.subtotalPaise)),
      tax: Number(formatMoney(totals.taxPaise)),
      serviceCharge: Number(formatMoney(totals.serviceChargePaise)),
      serviceChargePercent,
      net: Number(formatMoney(totals.grandTotalPaise)),
    };
  }, [cart, discountAmount, outlets]);

  const handleCheckout = () => {
    if (cart.length === 0) return;
    setErrorMsg('');
    if (activeTabOrderId) {
      addItemsMut.mutate({
        orderId: activeTabOrderId,
        items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
      });
      return;
    }
    const firstProd = cart[0].product;
    const isRoomCharge = paymentMethod === 'room_charge';
    const isOpenTab = paymentMethod === 'open_tab';
    if (isRoomCharge && !reservationId) {
      setErrorMsg('Please select an active in-house guest stay to post a Room Charge.');
      return;
    }
    if (paymentMethod === 'wallet' && !reservationId) {
      setErrorMsg('Please link an in-house guest stay to charge their Cashless Guest Wallet.');
      return;
    }
    const selectedStay = inHouseStays.find((r: any) => r.id === reservationId);
    createOrderMut.mutate({
      propertyId: firstProd.property_id,
      outletId: firstProd.outlet_id,
      orderType,
      tableId: tableId || undefined,
      customerName: customerName.trim() || selectedStay?.guest_name || undefined,
      reservationId: reservationId || undefined,
      guestId: selectedStay?.guest_id || undefined,
      roomId: selectedStay?.rooms?.[0]?.roomId || undefined,
      discountAmount,
      postToRoomFolio: isRoomCharge,
      items: cart.map((c) => ({ productId: c.product.id, quantity: c.quantity })),
      payments:
        isRoomCharge || isOpenTab
          ? []
          : [{ amount: Number(cartSummary.net.toFixed(2)), method: paymentMethod }],
    });
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <ShoppingBag className="w-6 h-6 text-[#F00018]" /> POS &amp; Billing Terminal
            </h1>
            <p className="text-sm text-slate-500">
              High-velocity 3-column POS with automatic KOT dispatch, GST calculation, and guest folio room-charge posting.
            </p>
          </div>
          <select
            value={selectedOutletId}
            onChange={(e) => setSelectedOutletId(e.target.value)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold"
          >
            <option value="all">All Outlets</option>
            {outlets.map((o: any) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.property_code})
              </option>
            ))}
          </select>
        </div>

        {/* Cashier Shift & Cash Drawer Status Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
          {activeShift ? (
            <>
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-bold uppercase text-[10px]">
                    Shift Open · {activeShift.shift_code}
                  </span>
                  <div className="text-slate-500 mt-0.5">Cashier: <strong className="text-slate-800">{activeShift.cashier_name}</strong></div>
                </div>
                <div className="font-mono">
                  <div className="text-[10px] uppercase text-slate-400">Float</div>
                  <div className="font-bold text-slate-800">{formatINR(activeShift.opening_float)}</div>
                </div>
                <div className="font-mono">
                  <div className="text-[10px] uppercase text-slate-400">Cash Sales</div>
                  <div className="font-bold text-emerald-700">{formatINR(activeShift.live?.cashSales)}</div>
                </div>
                <div className="font-mono">
                  <div className="text-[10px] uppercase text-slate-400">UPI / Card</div>
                  <div className="font-bold text-[#050A32]">
                    {formatINR(Number(activeShift.live?.upiSales || 0) + Number(activeShift.live?.cardSales || 0))}
                  </div>
                </div>
                <div className="font-mono">
                  <div className="text-[10px] uppercase text-slate-400">Expected Drawer</div>
                  <div className="font-bold text-[#F00018]">{formatINR(activeShift.live?.expectedCash)}</div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShiftModal('movement')}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Cash In / Petty Cash
                </button>
                <button
                  onClick={() => {
                    setActualCashCount(Number(activeShift.live?.expectedCash || 0));
                    setShiftModal('close');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#050A32] text-white text-xs font-bold"
                >
                  Close Shift &amp; Reconcile
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="text-xs text-slate-600">
                <strong>No Active Cashier Shift Open.</strong> Open your cash drawer shift to track float, cash drops, and end-of-shift variance.
              </div>
              <button
                onClick={() => setShiftModal('open')}
                className="px-4 py-2 rounded-xl bg-[#050A32] text-white text-xs font-bold"
              >
                Open Cashier Shift
              </button>
            </>
          )}
        </div>

        {shiftBanner && (
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-semibold text-indigo-900 flex items-center justify-between">
            <span>{shiftBanner}</span>
            <button onClick={() => setShiftBanner('')}><X className="w-3.5 h-3.5" /></button>
          </div>
        )}

        {lastOrderResult && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-3 text-sm text-emerald-900">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              <span>
                Order <strong>{lastOrderResult.order?.order_number}</strong> created · Invoice{' '}
                <strong>{lastOrderResult.invoice?.invoice_number}</strong> ({formatINR(lastOrderResult.order?.total_amount)})
                {lastOrderResult.kot && ` · KOT ${lastOrderResult.kot.kot_number} sent to Kitchen`}
                {lastOrderResult.folioPosted && ' · Posted to Guest Folio'}
              </span>
            </div>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-xs font-semibold text-emerald-800"
            >
              <Printer className="w-3.5 h-3.5" /> Print Receipt
            </button>
          </div>
        )}

        {/* Live Restaurant Table Floor Strip */}
        {tables.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Restaurant Tables — Live Floor Status ({tables.filter((t: any) => t.active_order_id).length} Occupied / {tables.length} Total)
              </div>
              {activeTabOrderId && (
                <button
                  onClick={() => setActiveTabOrderId(null)}
                  className="text-xs font-semibold text-[#F00018] hover:underline"
                >
                  Cancel Add-to-Tab Mode
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {tables.map((t: any) => {
                const isOccupied = Boolean(t.active_order_id);
                const isAddingHere = activeTabOrderId && activeTabOrderId === t.active_order_id;
                return (
                  <div
                    key={t.id}
                    className={`rounded-xl border px-3 py-2 text-xs flex items-center gap-2.5 ${
                      isAddingHere
                        ? 'border-[#F00018] bg-red-50'
                        : isOccupied
                          ? 'border-amber-300 bg-amber-50/70'
                          : tableId === t.id
                            ? 'border-[#050A32] bg-slate-100'
                            : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div>
                      <div className="font-bold text-slate-900">
                        {t.table_number}{' '}
                        <span className={`ml-1 text-[10px] uppercase ${isOccupied ? 'text-amber-700' : 'text-emerald-600'}`}>
                          {isOccupied ? 'Occupied' : 'Free'}
                        </span>
                      </div>
                      {isOccupied && (
                        <div className="text-[11px] font-mono text-slate-600">
                          {t.active_order_number} · {formatINR(t.active_order_total)}
                        </div>
                      )}
                    </div>
                    {isOccupied ? (
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            setOrderType('dine_in');
                            setTableId(t.id);
                            setActiveTabOrderId(t.active_order_id);
                          }}
                          className="px-2 py-1 rounded-lg bg-[#050A32] text-white text-[10px] font-bold"
                        >
                          + Add
                        </button>
                        <button
                          onClick={() => {
                            setSettleTableOrder(t);
                            setSettleMethod('upi');
                            setSettleReservationId(t.active_order_reservation_id || '');
                          }}
                          className="px-2 py-1 rounded-lg bg-emerald-600 text-white text-[10px] font-bold"
                        >
                          Settle
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => {
                          setOrderType('dine_in');
                          setTableId(t.id);
                          setActiveTabOrderId(null);
                        }}
                        className="px-2 py-1 rounded-lg border border-slate-300 text-[10px] font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Seat
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3-Column POS Workspace */}
        <div className="grid lg:grid-cols-12 gap-5 items-start">
          {/* Left: Categories */}
          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-3 space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 px-2 pb-1">Categories</div>
            <button
              onClick={() => setSelectedCategory('all')}
              className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold ${
                selectedCategory === 'all' ? 'bg-[#050A32] text-white' : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              All Items ({products.length})
            </button>
            {categories.map((cat: any) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold ${
                  selectedCategory === cat.id ? 'bg-[#050A32] text-white' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>

          {/* Center: Product Grid */}
          <div className="lg:col-span-6 space-y-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes, beverages, adventure passes..."
              className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#050A32]"
            />
            <div className="grid sm:grid-cols-2 gap-3">
              {filteredProducts.map((p: any) => (
                <button
                  key={p.id}
                  onClick={() => addToCart(p)}
                  className="text-left bg-white hover:border-[#F00018] rounded-xl border border-slate-200 p-4 transition flex flex-col justify-between gap-2 shadow-2xs"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono text-slate-400">{p.sku}</span>
                      {p.requires_kot && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">
                          <Utensils className="w-2.5 h-2.5" /> KOT
                        </span>
                      )}
                    </div>
                    <h3 className="font-semibold text-slate-900 mt-1 text-sm">{p.name}</h3>
                    <p className="text-[11px] text-slate-500">{p.outlet_name}</p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="font-mono font-bold text-[#050A32] text-sm">
                      {formatINR(p.selling_price)}
                    </span>
                    <span className="text-[11px] text-slate-500">GST {p.tax_rate_percent}%</span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Right: Cart & Billing */}
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 sticky top-20">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 className="font-bold text-slate-900">Current Order</h2>
              <span className="text-xs font-mono text-slate-500">{cart.length} line(s)</span>
            </div>

            {errorMsg && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <select
                value={orderType}
                onChange={(e) => setOrderType(e.target.value as any)}
                className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-medium"
              >
                <option value="dine_in">Dine-in</option>
                <option value="takeaway">Takeaway</option>
                <option value="room_service">Room Service</option>
                <option value="activity_counter">Activity Counter</option>
              </select>
              {orderType === 'dine_in' ? (
                <select
                  value={tableId}
                  onChange={(e) => setTableId(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                >
                  <option value="">Select Table</option>
                  {tables.map((t: any) => (
                    <option key={t.id} value={t.id}>
                      {t.table_number}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={reservationId}
                  onChange={(e) => setReservationId(e.target.value)}
                  className="px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-medium"
                >
                  <option value="">Link In-House Guest...</option>
                  {inHouseStays.map((r: any) => (
                    <option key={r.id} value={r.id}>
                      {r.rooms?.[0]?.roomNumber} — {r.guest_name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <input
              type="text"
              placeholder="Customer / Guest Name (optional)"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
            />

            {(paymentMethod === 'room_charge' || paymentMethod === 'wallet') && (
              <select
                value={reservationId}
                onChange={(e) => {
                  const rid = e.target.value;
                  setReservationId(rid);
                  const stay = inHouseStays.find((s: any) => s.id === rid);
                  if (stay && !customerName) setCustomerName(stay.guest_name || '');
                }}
                className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold"
              >
                <option value="">
                  {paymentMethod === 'wallet'
                    ? 'Select In-House Guest for Cashless Wallet...'
                    : 'Select Active Guest Stay for Room Charge...'}
                </option>
                {inHouseStays.map((r: any) => (
                  <option key={r.id} value={r.id}>
                    Room {r.rooms?.[0]?.roomNumber} · {r.guest_name} ({r.booking_reference})
                  </option>
                ))}
              </select>
            )}

            {/* Cart Items */}
            <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
              {cart.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-8">Tap menu items to add to bill.</p>
              ) : (
                cart.map((c) => (
                  <div key={c.product.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{c.product.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {formatINR(c.product.selling_price)} × {c.quantity}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button onClick={() => updateQty(c.product.id, -1)} className="p-1 rounded bg-slate-100 hover:bg-slate-200">
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="text-xs font-mono w-5 text-center">{c.quantity}</span>
                      <button onClick={() => updateQty(c.product.id, 1)} className="p-1 rounded bg-slate-100 hover:bg-slate-200">
                        <Plus className="w-3 h-3" />
                      </button>
                      <button onClick={() => updateQty(c.product.id, -c.quantity)} className="p-1 text-red-500">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Totals */}
            <div className="space-y-1.5 pt-3 border-t border-slate-100 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatINR(cartSummary.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST (CGST + SGST)</span>
                <span className="font-mono tabular-nums">{formatINR(cartSummary.tax)}</span>
              </div>
              {cartSummary.serviceCharge > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Service Charge ({cartSummary.serviceChargePercent}%)</span>
                  <span className="font-mono tabular-nums">{formatINR(cartSummary.serviceCharge)}</span>
                </div>
              )}
              <div className="flex items-center justify-between text-slate-600">
                <span>Discount (INR)</span>
                <input
                  type="number"
                  min="0"
                  value={discountAmount}
                  onChange={(e) => setDiscountAmount(Number(e.target.value || 0))}
                  className="w-20 text-right px-2 py-1 rounded border border-slate-200 font-mono"
                />
              </div>
              <div className="flex justify-between text-base font-bold text-[#050A32] pt-2 border-t border-slate-200">
                <span>Grand Total</span>
                <span className="font-mono tabular-nums">{formatINR(cartSummary.net)}</span>
              </div>
            </div>

            {/* Payment Method */}
            {!activeTabOrderId && (
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { id: 'upi', label: 'UPI' },
                  { id: 'card', label: 'Card' },
                  { id: 'cash', label: 'Cash' },
                  { id: 'room_charge', label: 'Room Charge' },
                  { id: 'wallet', label: 'Guest Wallet' },
                  { id: 'open_tab', label: 'Open Table Tab' },
                ].map((m) => (
                  <button
                    key={m.id}
                    onClick={() => setPaymentMethod(m.id)}
                    className={`py-2 px-2 rounded-lg text-xs font-semibold border transition ${
                      paymentMethod === m.id
                        ? 'bg-[#050A32] text-white border-[#050A32]'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}

            <button
              onClick={handleCheckout}
              disabled={cart.length === 0 || createOrderMut.isPending || addItemsMut.isPending}
              className="w-full py-3 rounded-xl bg-[#F00018] hover:bg-[#d10015] text-white font-bold text-sm transition disabled:opacity-50"
            >
              {createOrderMut.isPending || addItemsMut.isPending
                ? 'Processing...'
                : activeTabOrderId
                  ? `Add Items to Open Table Tab (${formatINR(cartSummary.net)})`
                  : paymentMethod === 'open_tab'
                    ? `Open Running Table Tab & Send KOT`
                    : paymentMethod === 'room_charge'
                      ? 'Post to Guest Room Folio'
                      : `Settle ${formatINR(cartSummary.net)} & Generate Bill`}
            </button>
          </div>
        </div>

        {/* Recent Invoices Table */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5">
          <h3 className="font-bold text-slate-900 mb-3 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#050A32]" /> Recent Invoices
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-slate-500 border-b border-slate-100">
                <tr>
                  <th className="py-2">Invoice #</th>
                  <th className="py-2">Customer</th>
                  <th className="py-2">Type</th>
                  <th className="py-2">Status</th>
                  <th className="py-2 text-right">Total</th>
                  <th className="py-2 text-right">Balance</th>
                  <th className="py-2 text-right">Tax Invoice</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(invoicesData?.invoices || []).slice(0, 10).map((inv: any) => (
                  <tr key={inv.id}>
                    <td className="py-2.5 font-mono font-semibold text-[#050A32]">{inv.invoice_number}</td>
                    <td className="py-2.5">{inv.customer_name}</td>
                    <td className="py-2.5 text-xs uppercase text-slate-500">{inv.invoice_type}</td>
                    <td className="py-2.5">
                      <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 capitalize">
                        {inv.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right font-mono tabular-nums font-semibold">{formatINR(inv.total_amount)}</td>
                    <td className="py-2.5 text-right font-mono tabular-nums text-xs">{formatINR(inv.balance_due)}</td>
                    <td className="py-2.5 text-right">
                      <button
                        onClick={() => setViewInvoiceId(inv.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-[#050A32]"
                      >
                        <Printer className="w-3 h-3" /> View / Print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Cashier Shift Modals (Open / Cash Drawer Movement / Close & Reconcile) */}
      {shiftModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-slate-900">
                {shiftModal === 'open'
                  ? 'Open Cashier Shift'
                  : shiftModal === 'movement'
                    ? 'Record Cash Drawer Movement'
                    : `Close Shift & Reconcile (${activeShift?.shift_code})`}
              </h3>
              <button onClick={() => setShiftModal(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            {shiftModal === 'open' && (
              <div className="space-y-3">
                <label className="block text-xs font-semibold text-slate-600">Opening Cash Drawer Float (INR)</label>
                <input type="number" min="0" value={openingFloat} onChange={(e) => setOpeningFloat(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShiftModal(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                  <button onClick={() => openShiftMut.mutate()} disabled={openShiftMut.isPending} className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-xs font-bold">
                    Open Shift
                  </button>
                </div>
              </div>
            )}
            {shiftModal === 'movement' && (
              <div className="space-y-3">
                <select value={movType} onChange={(e) => setMovType(e.target.value as any)} className="w-full px-3 py-2 rounded-lg border text-xs font-semibold">
                  <option value="petty_cash">Petty Cash Payout (Out)</option>
                  <option value="safe_drop">Safe Drop / Bank Deposit (Out)</option>
                  <option value="cash_out">Other Cash Out</option>
                  <option value="cash_in">Cash In / Float Top-up</option>
                </select>
                <input type="number" min="1" placeholder="Amount (INR)" value={movAmt || ''} onChange={(e) => setMovAmt(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
                <input placeholder="Reason / Voucher Note *" value={movReason} onChange={(e) => setMovReason(e.target.value)} className="w-full px-3 py-2 rounded-lg border text-sm" />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShiftModal(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                  <button onClick={() => drawerMovMut.mutate()} disabled={!movAmt || !movReason.trim() || drawerMovMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold disabled:opacity-40">
                    Record Movement
                  </button>
                </div>
              </div>
            )}
            {shiftModal === 'close' && activeShift && (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border space-y-1 font-mono">
                  <div className="flex justify-between"><span>Opening Float:</span><span>{formatINR(activeShift.opening_float)}</span></div>
                  <div className="flex justify-between"><span>Cash Sales:</span><span>{formatINR(activeShift.live?.cashSales)}</span></div>
                  <div className="flex justify-between"><span>Cash In / Out:</span><span>+{formatINR(activeShift.live?.cashIn)} / -{formatINR(activeShift.live?.cashOut)}</span></div>
                  <div className="flex justify-between font-bold text-[#050A32] border-t pt-1"><span>Expected Drawer Cash:</span><span>{formatINR(activeShift.live?.expectedCash)}</span></div>
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 mb-1">Actual Physical Cash Count (INR)</label>
                  <input type="number" min="0" value={actualCashCount} onChange={(e) => setActualCashCount(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg border font-mono text-sm" />
                </div>
                <input placeholder="Closing Handover Notes (optional)" value={closingNotes} onChange={(e) => setClosingNotes(e.target.value)} className="w-full px-3 py-2 rounded-lg border text-sm" />
                <div className="flex justify-end gap-2">
                  <button onClick={() => setShiftModal(null)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                  <button onClick={() => closeShiftMut.mutate()} disabled={closeShiftMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold">
                    Close Shift &amp; Lock Variance
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settle Open Restaurant Table Tab Modal */}
      {settleTableOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <div>
                <h3 className="font-bold text-slate-900">
                  Settle Table {settleTableOrder.table_number} — {settleTableOrder.active_order_number}
                </h3>
                <p className="text-xs text-slate-500">
                  Running Total: <strong className="font-mono text-[#050A32]">{formatINR(settleTableOrder.active_order_total)}</strong>
                </p>
              </div>
              <button onClick={() => setSettleTableOrder(null)}>
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'upi', label: 'UPI' },
                { id: 'card', label: 'Card' },
                { id: 'cash', label: 'Cash' },
                { id: 'room_charge', label: 'Post to Room Folio' },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => setSettleMethod(m.id)}
                  className={`py-2 px-3 rounded-lg text-xs font-semibold border ${
                    settleMethod === m.id ? 'bg-[#050A32] text-white border-[#050A32]' : 'bg-slate-50 text-slate-700 border-slate-200'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            {settleMethod === 'room_charge' && (
              <select
                value={settleReservationId}
                onChange={(e) => setSettleReservationId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-amber-50 text-xs font-semibold"
              >
                <option value="">Select Checked-In Guest Stay *</option>
                {inHouseStays.map((r: any) => (
                  <option key={r.id} value={r.id}>
                    Room {r.rooms?.[0]?.roomNumber} · {r.guest_name} ({r.booking_reference})
                  </option>
                ))}
              </select>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setSettleTableOrder(null)} className="px-4 py-2 rounded-lg border text-xs">
                Cancel
              </button>
              <button
                onClick={() => settleOrderMut.mutate()}
                disabled={settleOrderMut.isPending || (settleMethod === 'room_charge' && !settleReservationId)}
                className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold disabled:opacity-50"
              >
                {settleOrderMut.isPending
                  ? 'Settling...'
                  : settleMethod === 'room_charge'
                    ? 'Post Tab to Guest Folio & Free Table'
                    : `Collect ${formatINR(settleTableOrder.active_order_total)} & Free Table`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* F4: Red Rush Branded Printable GST Tax Invoice + Refund Modal */}
      {viewInvoiceId && invoiceDetail?.invoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl overflow-hidden my-auto">
            <div className="bg-[#050A32] text-white p-5 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <img src="/brands/red-rush/red-rush-original.png" alt="Red Rush" className="h-10 object-contain" />
                <div>
                  <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">Tax Invoice (GST)</div>
                  <div className="font-mono font-bold text-sm">{invoiceDetail.invoice.invoice_number}</div>
                </div>
              </div>
              <button onClick={() => setViewInvoiceId(null)} className="no-print p-1.5 rounded-lg bg-white/10">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4 text-xs">
              <div className="grid sm:grid-cols-2 gap-4 border-b pb-4">
                <div>
                  <div className="font-bold text-slate-900">{invoiceDetail.invoice.property_name}</div>
                  <div className="text-slate-600">{invoiceDetail.invoice.organization_name}</div>
                  <div className="text-slate-500">{invoiceDetail.invoice.property_address}</div>
                  <div className="font-mono text-slate-700 mt-1">GSTIN: {invoiceDetail.invoice.property_gstin}</div>
                </div>
                <div className="sm:text-right">
                  <div className="text-slate-500">Billed To</div>
                  <div className="font-bold text-slate-900 text-sm">{invoiceDetail.invoice.customer_name}</div>
                  {invoiceDetail.invoice.customer_gstin && (
                    <div className="font-mono text-slate-700">Customer GSTIN: {invoiceDetail.invoice.customer_gstin}</div>
                  )}
                  <div className="text-slate-500 mt-1">Issued: {new Date(invoiceDetail.invoice.issued_at).toLocaleString()}</div>
                </div>
              </div>

              <table className="w-full text-xs">
                <thead className="border-b text-left text-slate-500">
                  <tr>
                    <th className="py-2">Description</th>
                    <th className="py-2 text-right">Qty</th>
                    <th className="py-2 text-right">Rate</th>
                    <th className="py-2 text-right">Tax</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(invoiceDetail.items || []).map((it: any) => (
                    <tr key={it.id}>
                      <td className="py-2 font-medium text-slate-900">{it.description}</td>
                      <td className="py-2 text-right font-mono">{Number(it.quantity)}</td>
                      <td className="py-2 text-right font-mono">{formatINR(it.unit_price)}</td>
                      <td className="py-2 text-right font-mono">{formatINR(it.tax_amount)}</td>
                      <td className="py-2 text-right font-mono font-semibold">{formatINR(it.total_amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="border-t pt-3 space-y-1 text-right font-mono">
                <div>Subtotal: {formatINR(invoiceDetail.invoice.subtotal_amount)}</div>
                <div>CGST: {formatINR(invoiceDetail.invoice.cgst_amount)} · SGST: {formatINR(invoiceDetail.invoice.sgst_amount)}</div>
                <div className="text-base font-bold text-[#050A32]">Grand Total: {formatINR(invoiceDetail.invoice.total_amount)}</div>
                <div className="text-emerald-700">Paid: {formatINR(invoiceDetail.invoice.paid_amount)} · Refunded: {formatINR(invoiceDetail.invoice.refunded_amount)}</div>
              </div>

              <div className="no-print border-t pt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    placeholder="Refund INR"
                    value={refundAmt || ''}
                    onChange={(e) => setRefundAmt(Number(e.target.value))}
                    className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-300 font-mono text-xs"
                  />
                  <input
                    placeholder="Refund reason..."
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    className="w-40 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs"
                  />
                  <button
                    onClick={() => refundMut.mutate()}
                    disabled={!refundAmt || refundMut.isPending}
                    className="px-3 py-1.5 rounded-lg bg-red-50 text-[#F00018] border border-red-200 font-bold disabled:opacity-40"
                  >
                    Process Refund
                  </button>
                </div>
                <button
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#050A32] text-white font-bold"
                >
                  <Printer className="w-4 h-4" /> Print / Save PDF
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
