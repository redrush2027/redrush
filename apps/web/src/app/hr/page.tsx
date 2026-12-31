'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatDate } from '@/lib/api';
import { UserCheck, Clock, CalendarOff, Check, X, Plus } from 'lucide-react';

export default function HrPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'employees' | 'attendance' | 'leaves'>('employees');
  const [addOpen, setAddOpen] = useState(false);
  const [empForm, setEmpForm] = useState({ fullName: '', phone: '', email: '', departmentId: '' });

  const { data: deptData } = useQuery({
    queryKey: ['hr-departments'],
    queryFn: () => apiFetch('/hrms/departments'),
  });

  const createEmpMut = useMutation({
    mutationFn: () =>
      apiFetch('/hrms/employees', {
        method: 'POST',
        body: {
          ...empForm,
          propertyId: selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-employees'] });
      setAddOpen(false);
      setEmpForm({ fullName: '', phone: '', email: '', departmentId: '' });
    },
  });

  const { data: empData } = useQuery({
    queryKey: ['hr-employees', selectedPropertyId],
    queryFn: () => apiFetch(`/hrms/employees?propertyId=${selectedPropertyId}`),
  });

  const { data: attData } = useQuery({
    queryKey: ['hr-attendance', selectedPropertyId],
    queryFn: () => apiFetch(`/hrms/attendance?propertyId=${selectedPropertyId}`),
  });

  const { data: leavesData } = useQuery({
    queryKey: ['hr-leaves', selectedPropertyId],
    queryFn: () => apiFetch(`/hrms/leaves?propertyId=${selectedPropertyId}`),
  });

  const markAttMut = useMutation({
    mutationFn: (payload: any) => apiFetch('/hrms/attendance/mark', { method: 'POST', body: payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['hr-attendance'] });
      qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
  });

  const reviewLeaveMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'approved' | 'rejected' }) =>
      apiFetch(`/hrms/leaves/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['hr-leaves'] }),
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Human Resource Management (HRMS)</h1>
            <p className="text-sm text-slate-500">
              Manage resort &amp; adventure park staff, daily attendance check-ins, shift rosters, and leave approvals.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setAddOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
            >
              <Plus className="w-3.5 h-3.5" /> Add Employee
            </button>
            <div className="flex gap-1 bg-white p-1 rounded-xl border border-slate-200">
            {[
              { id: 'employees', label: 'Employees', icon: UserCheck },
              { id: 'attendance', label: 'Attendance', icon: Clock },
              { id: 'leaves', label: 'Leaves', icon: CalendarOff },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id as any)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold ${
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

        {tab === 'employees' && (
          <>
            <div className="md:hidden space-y-3">
              {(empData?.employees || []).map((e: any) => (
                <div key={e.id} className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 text-sm">{e.full_name}</div>
                      <div className="text-xs font-mono text-slate-400">{e.employee_code} · {e.department_name || 'General'}</div>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-600">{e.property_name}</span>
                  </div>
                  <div className="text-xs text-slate-600">{e.phone || e.email || '—'} · Joined {formatDate(e.joining_date)}</div>
                  <div className="flex gap-2 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => markAttMut.mutate({ employeeId: e.id, propertyId: e.property_id, action: 'check_in' })}
                      className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                    >
                      Check In
                    </button>
                    <button
                      onClick={() => markAttMut.mutate({ employeeId: e.id, propertyId: e.property_id, action: 'check_out' })}
                      className="flex-1 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-bold"
                    >
                      Check Out
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Department</th>
                  <th className="px-4 py-3">Property</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Joined</th>
                  <th className="px-4 py-3 text-right">Today Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(empData?.employees || []).map((e: any) => (
                  <tr key={e.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{e.full_name}</div>
                      <div className="text-xs font-mono text-slate-400">{e.employee_code}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">{e.department_name || '—'}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{e.property_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{e.phone || e.email}</td>
                    <td className="px-4 py-3 text-xs font-mono text-slate-500">{formatDate(e.joining_date)}</td>
                    <td className="px-4 py-3 text-right space-x-1.5">
                      <button
                        onClick={() =>
                          markAttMut.mutate({ employeeId: e.id, propertyId: e.property_id, action: 'check_in' })
                        }
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                      >
                        Check In
                      </button>
                      <button
                        onClick={() =>
                          markAttMut.mutate({ employeeId: e.id, propertyId: e.property_id, action: 'check_out' })
                        }
                        className="px-2.5 py-1 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold"
                      >
                        Check Out
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}

        {tab === 'attendance' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Property</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Check In</th>
                  <th className="px-4 py-3">Check Out</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(attData?.attendance || []).map((a: any) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{a.employee_name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{a.property_name}</td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 capitalize">
                        {a.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {a.check_in_at ? new Date(a.check_in_at).toLocaleTimeString() : '—'}
                    </td>
                    <td className="px-4 py-3 text-xs font-mono">
                      {a.check_out_at ? new Date(a.check_out_at).toLocaleTimeString() : 'Active'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'leaves' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-5">
            {(leavesData?.leaves || []).length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">No pending leave requests.</p>
            ) : (
              <div className="space-y-3">
                {leavesData.leaves.map((l: any) => (
                  <div key={l.id} className="p-4 rounded-xl border border-slate-200 flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-sm">{l.employee_name} ({l.leave_type})</div>
                      <div className="text-xs text-slate-500">
                        {formatDate(l.start_date)} → {formatDate(l.end_date)} · {l.reason}
                      </div>
                    </div>
                    {l.status === 'pending' ? (
                      <div className="flex gap-2">
                        <button
                          onClick={() => reviewLeaveMut.mutate({ id: l.id, status: 'approved' })}
                          className="p-2 rounded-lg bg-emerald-600 text-white"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => reviewLeaveMut.mutate({ id: l.id, status: 'rejected' })}
                          className="p-2 rounded-lg bg-red-600 text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold uppercase px-2.5 py-1 rounded-full bg-slate-100">
                        {l.status}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {addOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Add Staff Employee</h3>
              <button onClick={() => setAddOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createEmpMut.mutate();
              }}
              className="space-y-3"
            >
              <input required placeholder="Full Name *" value={empForm.fullName} onChange={(e) => setEmpForm({ ...empForm, fullName: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Mobile" value={empForm.phone} onChange={(e) => setEmpForm({ ...empForm, phone: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
                <input type="email" placeholder="Email" value={empForm.email} onChange={(e) => setEmpForm({ ...empForm, email: e.target.value })} className="px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <select value={empForm.departmentId} onChange={(e) => setEmpForm({ ...empForm, departmentId: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                <option value="">Select Department</option>
                {(deptData?.departments || []).map((d: any) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setAddOpen(false)} className="px-4 py-2 rounded-lg border text-xs">Cancel</button>
                <button type="submit" disabled={createEmpMut.isPending} className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-xs font-bold">
                  {createEmpMut.isPending ? 'Saving...' : 'Create Employee'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
