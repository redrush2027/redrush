'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR, formatDate } from '@/lib/api';
import { Users, Kanban, Plus, MessageSquare, X } from 'lucide-react';

const LEAD_STAGES = ['new', 'contacted', 'follow_up', 'interested', 'negotiation', 'converted', 'lost'];

export default function CrmPage() {
  const { selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'guests' | 'pipeline' | 'feedback'>('guests');
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [enqForm, setEnqForm] = useState({ contactName: '', phone: '', email: '', source: 'website', estimatedValue: 25000, message: '' });

  const { data: guestsData } = useQuery({
    queryKey: ['crm-guests'],
    queryFn: () => apiFetch('/crm/guests'),
  });

  const { data: leadsData } = useQuery({
    queryKey: ['crm-leads', selectedPropertyId],
    queryFn: () => apiFetch(`/crm/leads?propertyId=${selectedPropertyId}`),
  });

  const { data: feedbackData } = useQuery({
    queryKey: ['crm-feedback', selectedPropertyId],
    queryFn: () => apiFetch(`/crm/feedback?propertyId=${selectedPropertyId}`),
  });

  const leadStatusMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      apiFetch(`/crm/leads/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['crm-leads'] }),
  });

  const createEnqMut = useMutation({
    mutationFn: (payload: any) => apiFetch('/crm/enquiries', { method: 'POST', body: payload }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-leads'] });
      setEnquiryOpen(false);
      setEnqForm({ contactName: '', phone: '', email: '', source: 'website', estimatedValue: 25000, message: '' });
    },
  });

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Guests &amp; CRM Pipeline</h1>
            <p className="text-sm text-slate-500">
              Centralized guest database, lifetime spend tracking, multi-channel enquiries, and 7-stage lead conversion pipeline.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setEnquiryOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F00018] text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" /> New Enquiry / Lead
            </button>
            <div className="flex gap-1 bg-white p-1 rounded-xl border border-slate-200">
              {[
                { id: 'guests', label: 'Guests', icon: Users },
                { id: 'pipeline', label: 'Lead Pipeline', icon: Kanban },
                { id: 'feedback', label: 'Feedback', icon: MessageSquare },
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

        {tab === 'guests' && (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-left text-xs font-semibold text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Contact</th>
                  <th className="px-4 py-3">Segment</th>
                  <th className="px-4 py-3">Consent</th>
                  <th className="px-4 py-3 text-right">Visits</th>
                  <th className="px-4 py-3 text-right">Total Spend</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(guestsData?.guests || []).map((g: any) => (
                  <tr key={g.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{g.full_name}</div>
                      <div className="text-xs font-mono text-slate-400">{g.guest_code}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <div>{g.mobile}</div>
                      <div>{g.email || '—'}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold uppercase bg-slate-100 text-[#050A32]">
                        {g.category}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      WA: {g.whatsapp_opt_in ? 'Opted-in' : 'No'} · Mktg: {g.marketing_consent ? 'Yes' : 'No'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{g.total_visits}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-[#050A32]">
                      {formatINR(g.total_spent)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'pipeline' && (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(leadsData?.leads || []).map((l: any) => (
              <div key={l.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-slate-900 text-sm">{l.title}</h3>
                    <p className="text-xs text-slate-500">{l.contact_name} · {l.phone}</p>
                  </div>
                  <span className="font-mono font-bold text-xs text-[#F00018]">
                    {formatINR(l.estimated_value)}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{l.notes || 'No notes yet.'}</p>
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                  <span className="text-slate-500">Follow-up: {formatDate(l.follow_up_date)}</span>
                  <select
                    value={l.status}
                    onChange={(e) => leadStatusMut.mutate({ id: l.id, status: e.target.value })}
                    className="px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold capitalize"
                  >
                    {LEAD_STAGES.map((st) => (
                      <option key={st} value={st}>
                        {st.replace('_', ' ')}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))}
          </div>
        )}

        {tab === 'feedback' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            {(feedbackData?.feedback || []).length === 0 ? (
              <p className="text-sm text-slate-500 text-center py-8">No guest feedback or complaints logged yet.</p>
            ) : (
              <div className="space-y-3">
                {feedbackData.feedback.map((f: any) => (
                  <div key={f.id} className="p-4 rounded-xl border border-slate-200">
                    <div className="font-semibold text-sm">{f.guest_name || 'Guest'} · Rating {f.rating}/5</div>
                    <p className="text-xs text-slate-600 mt-1">{f.comments}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {enquiryOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-slate-900">New Enquiry &amp; Lead</h3>
              <button onClick={() => setEnquiryOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createEnqMut.mutate({
                  ...enqForm,
                  propertyId: selectedPropertyId !== 'all' ? selectedPropertyId : undefined,
                });
              }}
              className="space-y-3"
            >
              <input
                required
                placeholder="Contact Name"
                value={enqForm.contactName}
                onChange={(e) => setEnqForm({ ...enqForm, contactName: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
              <input
                required
                placeholder="Phone (+91...)"
                value={enqForm.phone}
                onChange={(e) => setEnqForm({ ...enqForm, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={enqForm.source}
                  onChange={(e) => setEnqForm({ ...enqForm, source: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                >
                  <option value="website">Website</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="phone">Phone</option>
                  <option value="walk_in">Walk-in</option>
                  <option value="referral">Referral</option>
                </select>
                <input
                  type="number"
                  placeholder="Est. Value (INR)"
                  value={enqForm.estimatedValue}
                  onChange={(e) => setEnqForm({ ...enqForm, estimatedValue: Number(e.target.value) })}
                  className="px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <textarea
                placeholder="Enquiry notes / group requirements..."
                value={enqForm.message}
                onChange={(e) => setEnqForm({ ...enqForm, message: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                rows={3}
              />
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEnquiryOpen(false)} className="px-4 py-2 rounded-lg border text-sm">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#F00018] text-white text-sm font-semibold">
                  Save Lead
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
