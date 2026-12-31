'use client';

import React, { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatDate } from '@/lib/api';
import { ArrowLeftRight, CalendarDays, ShieldAlert, X } from 'lucide-react';

export default function CalendarPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [reassignTarget, setReassignTarget] = useState<{ bookingId: string; ref: string } | null>(null);
  const [newRoomId, setNewRoomId] = useState('');
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockForm, setBlockForm] = useState({
    roomId: '',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
    reason: 'Preventative Maintenance',
  });
  const [msg, setMsg] = useState('');

  const { data } = useQuery({
    queryKey: ['pms-calendar', selectedPropertyId],
    queryFn: () => apiFetch(`/pms/calendar?propertyId=${selectedPropertyId}`),
  });

  const blockMut = useMutation({
    mutationFn: () => {
      const targetRoom = (data?.rooms || []).find((r: any) => r.id === blockForm.roomId);
      return apiFetch('/pms/room-blocks', {
        method: 'POST',
        body: {
          ...blockForm,
          propertyId:
            targetRoom?.property_id ||
            (selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id),
        },
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pms-calendar'] });
      qc.invalidateQueries({ queryKey: ['visual-board'] });
      setBlockOpen(false);
      setMsg('Room maintenance block created and enforced on booking availability.');
    },
    onError: (err: any) => setMsg(err.message || 'Could not block room'),
  });

  const unblockMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/pms/room-blocks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pms-calendar'] });
      qc.invalidateQueries({ queryKey: ['visual-board'] });
      setMsg('Room maintenance block removed.');
    },
  });

  const reassignMut = useMutation({
    mutationFn: ({ id, roomId }: { id: string; roomId: string }) =>
      apiFetch(`/pms/reservations/${id}/reassign-room`, {
        method: 'POST',
        body: { newRoomId: roomId },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pms-calendar'] });
      setReassignTarget(null);
      setMsg('Room allocation updated and validated on server.');
    },
    onError: (err: any) => setMsg(err.message || 'Conflict detected'),
  });

  const days = useMemo(() => {
    const start = data?.from ? new Date(`${data.from}T00:00:00Z`) : new Date();
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(start.getTime() + i * 86_400_000);
      return d.toISOString().slice(0, 10);
    });
  }, [data?.from]);

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-6 h-6 text-[#F00018]" /> Interactive Booking Calendar
            </h1>
            <p className="text-sm text-slate-500">
              14-day room-wise allocation tape chart. Click any booking to reassign rooms with live overlap validation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-600" /> Checked-in</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-[#050A32]" /> Confirmed</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-500" /> Tentative</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-rose-600" /> Blocked</span>
            <button
              onClick={() => {
                setBlockForm((f) => ({ ...f, roomId: f.roomId || data?.rooms?.[0]?.id || '' }));
                setBlockOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#F00018] text-white font-bold"
            >
              <ShieldAlert className="w-3.5 h-3.5" /> Block Room
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs font-medium text-blue-900">
            {msg}
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="p-3 text-left font-semibold text-slate-700 sticky left-0 bg-slate-50 min-w-[180px] border-r border-slate-200">
                  Accommodation
                </th>
                {days.map((d) => (
                  <th key={d} className="p-2 text-center font-mono text-slate-600 min-w-[78px] border-r border-slate-100">
                    {d.slice(5)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data?.rooms || []).map((rm: any) => {
                const roomBookings = (data?.bookings || []).filter((b: any) => b.room_id === rm.id);
                const roomBlocks = (data?.blocks || []).filter((bl: any) => bl.room_id === rm.id);
                return (
                  <tr key={rm.id} className="hover:bg-slate-50/50">
                    <td className="p-3 sticky left-0 bg-white border-r border-slate-200">
                      <div className="font-mono font-bold text-[#050A32]">{rm.room_number}</div>
                      <div className="text-[11px] text-slate-500 truncate max-w-[160px]">{rm.category_name}</div>
                    </td>
                    {days.map((day) => {
                      const match = roomBookings.find(
                        (b: any) => formatDate(b.check_in_date) <= day && formatDate(b.check_out_date) > day,
                      );
                      const blockMatch = !match
                        ? roomBlocks.find(
                            (bl: any) => formatDate(bl.start_date) <= day && formatDate(bl.end_date) > day,
                          )
                        : null;
                      return (
                        <td key={day} className="p-1 border-r border-slate-100 text-center">
                          {match ? (
                            <button
                              onClick={() => {
                                setReassignTarget({ bookingId: match.id, ref: match.booking_reference });
                                setNewRoomId(rm.id);
                              }}
                              title={`${match.guest_name} (${match.booking_reference}) — Click to reassign`}
                              className={`w-full py-1.5 px-1 rounded text-[10px] font-semibold text-white truncate transition hover:opacity-90 ${
                                match.status === 'checked_in'
                                  ? 'bg-emerald-600'
                                  : match.status === 'confirmed'
                                  ? 'bg-[#050A32]'
                                  : 'bg-amber-500'
                              }`}
                            >
                              {match.guest_name.split(' ')[0]}
                            </button>
                          ) : blockMatch ? (
                            <button
                              onClick={() => {
                                if (confirm(`Remove maintenance block "${blockMatch.reason}" on ${rm.room_number}?`)) {
                                  unblockMut.mutate(blockMatch.id);
                                }
                              }}
                              title={`Blocked: ${blockMatch.reason} — Click to unblock`}
                              className="w-full py-1.5 px-1 rounded text-[10px] font-bold text-white bg-rose-600 hover:bg-rose-700 truncate"
                            >
                              Blocked
                            </button>
                          ) : (
                            <span className="text-slate-300">·</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {blockOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
              <div className="flex justify-between items-center border-b pb-2">
                <h3 className="font-bold text-slate-900 flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-[#F00018]" /> Block Room / Tent on Calendar
                </h3>
                <button onClick={() => setBlockOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  blockMut.mutate();
                }}
                className="space-y-3"
              >
                <select
                  required
                  value={blockForm.roomId}
                  onChange={(e) => setBlockForm({ ...blockForm, roomId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="">Select Room / Unit *</option>
                  {(data?.rooms || []).map((rm: any) => (
                    <option key={rm.id} value={rm.id}>
                      {rm.room_number} — {rm.category_name} ({rm.property_code})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    required
                    value={blockForm.startDate}
                    onChange={(e) => setBlockForm({ ...blockForm, startDate: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                  <input
                    type="date"
                    required
                    value={blockForm.endDate}
                    onChange={(e) => setBlockForm({ ...blockForm, endDate: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
                  />
                </div>
                <input
                  required
                  placeholder="Block Reason (e.g. AC Repair, Deep Cleaning)"
                  value={blockForm.reason}
                  onChange={(e) => setBlockForm({ ...blockForm, reason: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setBlockOpen(false)} className="px-4 py-2 rounded-lg border text-xs">
                    Cancel
                  </button>
                  <button type="submit" disabled={blockMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold">
                    {blockMut.isPending ? 'Blocking...' : 'Apply Block'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {reassignTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
              <h3 className="font-bold text-slate-900 flex items-center gap-2">
                <ArrowLeftRight className="w-4 h-4 text-[#F00018]" /> Reassign Room ({reassignTarget.ref})
              </h3>
              <select
                value={newRoomId}
                onChange={(e) => setNewRoomId(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              >
                {(data?.rooms || []).map((rm: any) => (
                  <option key={rm.id} value={rm.id}>
                    {rm.room_number} — {rm.category_name} ({rm.property_code})
                  </option>
                ))}
              </select>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setReassignTarget(null)}
                  className="px-4 py-2 rounded-lg border border-slate-200 text-sm"
                >
                  Cancel
                </button>
                <button
                  onClick={() => reassignMut.mutate({ id: reassignTarget.bookingId, roomId: newRoomId })}
                  className="px-4 py-2 rounded-lg bg-[#050A32] text-white text-sm font-semibold"
                >
                  Validate &amp; Move
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
