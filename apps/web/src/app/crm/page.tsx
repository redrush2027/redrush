'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, formatINR, formatDate } from '@/lib/api';
import {
  Users,
  Kanban,
  Plus,
  MessageSquare,
  X,
  Megaphone,
  Search,
  Star,
  Send,
  History,
  CheckCircle2,
  AlertTriangle,
  UserPlus,
  Repeat,
} from 'lucide-react';

const LEAD_STAGES = ['new', 'contacted', 'follow_up', 'interested', 'negotiation', 'converted', 'lost'];
const SEGMENTS = ['all', 'new', 'repeat', 'vip', 'corporate', 'group'];

export default function CrmPage() {
  const { user, selectedPropertyId } = useAuth();
  const qc = useQueryClient();
  const defaultPropId = selectedPropertyId !== 'all' ? selectedPropertyId : user?.properties[0]?.id || '';

  const [tab, setTab] = useState<'guests' | 'pipeline' | 'feedback' | 'campaigns'>('guests');
  const [banner, setBanner] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Guest Directory filters & modals
  const [guestSearch, setGuestSearch] = useState('');
  const [segmentFilter, setSegmentFilter] = useState('all');
  const [addGuestOpen, setAddGuestOpen] = useState(false);
  const [guestForm, setGuestForm] = useState({
    fullName: '',
    mobile: '',
    email: '',
    city: '',
    category: 'new',
    marketingConsent: true,
    whatsappOptIn: true,
    roomPreference: '',
    dietary: '',
    specialOccasion: '',
    notes: '',
  });
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [editPrefs, setEditPrefs] = useState({
    category: 'new',
    roomPreference: '',
    dietary: '',
    specialOccasion: '',
    notes: '',
  });

  // Enquiry / Lead Modal
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [enqForm, setEnqForm] = useState({
    contactName: '',
    phone: '',
    email: '',
    source: 'website',
    estimatedValue: 25000,
    followUpDate: '',
    message: '',
  });

  // Feedback Modal
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [fbForm, setFbForm] = useState({
    guestId: '',
    rating: 5,
    comments: '',
    isComplaint: false,
  });

  // Promotional Campaign Modal
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [campForm, setCampForm] = useState({
    name: '',
    channel: 'whatsapp',
    targetSegment: 'all',
    promoCode: '',
    discountPercent: 15,
    subject: '',
    message: '',
  });

  const { data: guestsData } = useQuery({
    queryKey: ['crm-guests', segmentFilter, guestSearch],
    queryFn: () =>
      apiFetch(`/crm/guests?category=${encodeURIComponent(segmentFilter)}&search=${encodeURIComponent(guestSearch)}`),
  });

  const { data: guestHistoryData } = useQuery({
    queryKey: ['crm-guest-history', selectedGuestId],
    queryFn: () => apiFetch(`/crm/guests/${selectedGuestId}/history`),
    enabled: Boolean(selectedGuestId),
  });

  const { data: leadsData } = useQuery({
    queryKey: ['crm-leads', selectedPropertyId],
    queryFn: () => apiFetch(`/crm/leads?propertyId=${selectedPropertyId}`),
    enabled: tab === 'pipeline',
  });

  const { data: feedbackData } = useQuery({
    queryKey: ['crm-feedback', selectedPropertyId],
    queryFn: () => apiFetch(`/crm/feedback?propertyId=${selectedPropertyId}`),
    enabled: tab === 'feedback',
  });

  const { data: campaignsData } = useQuery({
    queryKey: ['crm-campaigns'],
    queryFn: () => apiFetch('/crm/campaigns'),
    enabled: tab === 'campaigns',
  });

  const createGuestMut = useMutation({
    mutationFn: () =>
      apiFetch('/crm/guests', {
        method: 'POST',
        body: {
          fullName: guestForm.fullName,
          mobile: guestForm.mobile,
          email: guestForm.email,
          city: guestForm.city,
          category: guestForm.category,
          marketingConsent: guestForm.marketingConsent,
          whatsappOptIn: guestForm.whatsappOptIn,
          notes: guestForm.notes,
          preferences: {
            roomPreference: guestForm.roomPreference,
            dietary: guestForm.dietary,
            specialOccasion: guestForm.specialOccasion,
          },
        },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['crm-guests'] });
      setAddGuestOpen(false);
      setGuestForm({
        fullName: '', mobile: '', email: '', city: '', category: 'new',
        marketingConsent: true, whatsappOptIn: true, roomPreference: '', dietary: '', specialOccasion: '', notes: '',
      });
      setErrorMsg('');
      setBanner(`Guest profile "${res.guest.full_name}" created.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not create guest'),
  });

  const updateGuestMut = useMutation({
    mutationFn: () =>
      apiFetch(`/crm/guests/${selectedGuestId}`, {
        method: 'PATCH',
        body: {
          category: editPrefs.category,
          notes: editPrefs.notes,
          preferences: {
            roomPreference: editPrefs.roomPreference,
            dietary: editPrefs.dietary,
            specialOccasion: editPrefs.specialOccasion,
          },
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-guests'] });
      qc.invalidateQueries({ queryKey: ['crm-guest-history', selectedGuestId] });
      setErrorMsg('');
      setBanner('Guest preferences & segment updated.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to update guest'),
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
      setEnqForm({ contactName: '', phone: '', email: '', source: 'website', estimatedValue: 25000, followUpDate: '', message: '' });
      setErrorMsg('');
      setBanner('Enquiry & pipeline lead logged.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not create enquiry'),
  });

  const createFeedbackMut = useMutation({
    mutationFn: () =>
      apiFetch('/crm/feedback', {
        method: 'POST',
        body: {
          propertyId: defaultPropId,
          guestId: fbForm.guestId || undefined,
          rating: Number(fbForm.rating),
          comments: fbForm.comments,
          isComplaint: fbForm.isComplaint,
        },
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['crm-feedback'] });
      setFeedbackOpen(false);
      setFbForm({ guestId: '', rating: 5, comments: '', isComplaint: false });
      setErrorMsg('');
      setBanner('Guest feedback & satisfaction score recorded.');
    },
    onError: (e: any) => setErrorMsg(e.message || 'Could not log feedback'),
  });

  const createCampaignMut = useMutation({
    mutationFn: () =>
      apiFetch('/crm/campaigns', {
        method: 'POST',
        body: {
          ...campForm,
          propertyId: defaultPropId || undefined,
          discountPercent: Number(campForm.discountPercent || 0),
        },
      }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['crm-campaigns'] });
      setCampaignOpen(false);
      setCampForm({ name: '', channel: 'whatsapp', targetSegment: 'all', promoCode: '', discountPercent: 15, subject: '', message: '' });
      setErrorMsg('');
      setBanner(`Promotional campaign "${res.campaign.name}" saved as draft.`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to create campaign'),
  });

  const sendCampaignMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/crm/campaigns/${id}/send`, { method: 'POST' }),
    onSuccess: (res: any) => {
      qc.invalidateQueries({ queryKey: ['crm-campaigns'] });
      setErrorMsg('');
      setBanner(`Campaign "${res.campaign.name}" dispatched to ${res.campaign.sent_count} opted-in guest(s).`);
    },
    onError: (e: any) => setErrorMsg(e.message || 'Failed to send campaign'),
  });

  const openGuestDrawer = (g: any) => {
    setSelectedGuestId(g.id);
    const prefs = g.preferences || {};
    setEditPrefs({
      category: g.category || 'new',
      roomPreference: prefs.roomPreference || '',
      dietary: prefs.dietary || '',
      specialOccasion: prefs.specialOccasion || '',
      notes: g.notes || '',
    });
  };

  const fbSummary = feedbackData?.summary || { totalReviews: 0, avgRating: 0, complaintsCount: 0, positivePercent: 100 };

  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold text-slate-900">Guests &amp; CRM Relationship Hub</h1>
              <p className="text-sm text-slate-500">
                Centralized guest profiles &amp; preferences, repeat guest tracking, lead pipeline, satisfaction reviews, and promotional campaigns.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                onClick={() => setAddGuestOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-xs font-bold hover:bg-slate-50"
              >
                <UserPlus className="w-4 h-4 text-[#050A32]" /> Add Guest
              </button>
              <button
                onClick={() => setEnquiryOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
              >
                <Plus className="w-4 h-4" /> New Enquiry / Lead
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1 bg-white p-1 rounded-xl border border-slate-200">
              {[
                { id: 'guests', label: 'Guests & Profiles', icon: Users },
                { id: 'pipeline', label: 'Lead Pipeline', icon: Kanban },
                { id: 'feedback', label: 'Feedback & Reviews', icon: MessageSquare },
                { id: 'campaigns', label: 'Promotional Campaigns', icon: Megaphone },
              ].map((t) => {
                const Icon = t.icon;
                return (
                  <button
                    key={t.id}
                    onClick={() => setTab(t.id as any)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                      tab === t.id ? 'bg-[#050A32] text-white' : 'text-slate-600 hover:bg-slate-50'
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
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {banner}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-900 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" /> {errorMsg}
          </div>
        )}

        {/* TAB 1: GUESTS, PREFERENCES & HISTORY */}
        {tab === 'guests' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={guestSearch}
                  onChange={(e) => setGuestSearch(e.target.value)}
                  placeholder="Search guest by name, mobile, or email..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {SEGMENTS.map((seg) => (
                  <button
                    key={seg}
                    onClick={() => setSegmentFilter(seg)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase ${
                      segmentFilter === seg ? 'bg-[#050A32] text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {seg}
                  </button>
                ))}
              </div>
            </div>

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
                    <th className="px-4 py-3 text-right">Profile</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(guestsData?.guests || []).map((g: any) => (
                    <tr key={g.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                          {g.full_name}
                          {(g.is_repeat_guest || Number(g.total_visits) >= 2) && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              <Repeat className="w-2.5 h-2.5" /> Repeat
                            </span>
                          )}
                        </div>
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
                      <td className="px-4 py-3 text-right">
                        <button
                          onClick={() => openGuestDrawer(g)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <History className="w-3.5 h-3.5" /> History &amp; Prefs
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 2: LEAD PIPELINE */}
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

        {/* TAB 3: FEEDBACK, REVIEWS & SATISFACTION */}
        {tab === 'feedback' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">Average Rating</div>
                <div className="text-2xl font-mono font-black text-[#050A32] mt-1 flex items-center gap-1.5">
                  {fbSummary.avgRating || '—'} <Star className="w-5 h-5 text-amber-500 fill-amber-400" />
                </div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">Total Reviews</div>
                <div className="text-2xl font-mono font-black text-slate-900 mt-1">{fbSummary.totalReviews}</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">Satisfaction (4★+)</div>
                <div className="text-2xl font-mono font-black text-emerald-700 mt-1">{fbSummary.positivePercent}%</div>
              </div>
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="text-[11px] font-bold uppercase text-slate-500">Flagged Complaints</div>
                <div className="text-2xl font-mono font-black text-[#F00018] mt-1">{fbSummary.complaintsCount}</div>
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-bold text-slate-900">Guest Reviews &amp; Satisfaction Log</h2>
                <button
                  onClick={() => setFeedbackOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#050A32] text-white text-xs font-bold"
                >
                  <Plus className="w-3.5 h-3.5" /> Log Feedback
                </button>
              </div>
              {(feedbackData?.feedback || []).length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">No guest feedback or complaints logged yet.</p>
              ) : (
                <div className="space-y-3">
                  {feedbackData.feedback.map((f: any) => (
                    <div key={f.id} className="p-4 rounded-xl border border-slate-200 flex items-start justify-between gap-4">
                      <div>
                        <div className="font-semibold text-sm flex items-center gap-2">
                          <span>{f.guest_name || 'Guest'}</span>
                          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 text-xs font-bold">{f.rating}/5 ★</span>
                          {f.is_complaint && (
                            <span className="px-2 py-0.5 rounded bg-red-100 text-[#F00018] text-[10px] font-bold uppercase">Complaint</span>
                          )}
                        </div>
                        <p className="text-xs text-slate-600 mt-1">{f.comments || 'No comments'}</p>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono">{formatDate(f.created_at)}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: PROMOTIONAL CAMPAIGN RECORDS */}
        {tab === 'campaigns' && (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-bold text-slate-900">Promotional Campaigns &amp; Offers</h2>
                <p className="text-xs text-slate-500">Create targeted WhatsApp, Email, or SMS campaigns for opted-in guest segments.</p>
              </div>
              <button
                onClick={() => setCampaignOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F00018] text-white text-xs font-bold"
              >
                <Plus className="w-3.5 h-3.5" /> New Campaign
              </button>
            </div>

            {(campaignsData?.campaigns || []).length === 0 ? (
              <div className="text-xs text-slate-400 py-8 text-center">No promotional campaigns created yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-500 uppercase">
                    <tr>
                      <th className="p-2.5">Campaign</th>
                      <th className="p-2.5">Channel</th>
                      <th className="p-2.5">Segment</th>
                      <th className="p-2.5">Promo Code</th>
                      <th className="p-2.5 text-right">Sent / Audience</th>
                      <th className="p-2.5">Status</th>
                      <th className="p-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {campaignsData.campaigns.map((c: any) => (
                      <tr key={c.id}>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900">{c.name}</div>
                          <div className="text-[11px] text-slate-500 truncate max-w-xs">{c.message}</div>
                        </td>
                        <td className="p-2.5 uppercase font-semibold">{c.channel}</td>
                        <td className="p-2.5 uppercase">{c.target_segment}</td>
                        <td className="p-2.5 font-mono font-bold text-[#050A32]">
                          {c.promo_code ? `${c.promo_code} (${c.discount_percent}% OFF)` : '—'}
                        </td>
                        <td className="p-2.5 text-right font-mono">{c.sent_count} / {c.audience_count}</td>
                        <td className="p-2.5">
                          <span className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                            c.status === 'sent' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                          }`}>
                            {c.status}
                          </span>
                        </td>
                        <td className="p-2.5 text-right">
                          {c.status !== 'sent' && (
                            <button
                              onClick={() => sendCampaignMut.mutate(c.id)}
                              disabled={sendCampaignMut.isPending}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#050A32] text-white font-bold"
                            >
                              <Send className="w-3 h-3" /> Send Now
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Modal: Add Guest */}
      {addGuestOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl my-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Add Centralized Guest Profile</h3>
              <button onClick={() => setAddGuestOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createGuestMut.mutate(); }} className="space-y-3 text-xs">
              <input required placeholder="Full Name *" value={guestForm.fullName} onChange={(e) => setGuestForm({ ...guestForm, fullName: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input required placeholder="Mobile *" value={guestForm.mobile} onChange={(e) => setGuestForm({ ...guestForm, mobile: e.target.value })} className="px-3 py-2 rounded-lg border" />
                <input placeholder="Email" type="email" value={guestForm.email} onChange={(e) => setGuestForm({ ...guestForm, email: e.target.value })} className="px-3 py-2 rounded-lg border" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="City" value={guestForm.city} onChange={(e) => setGuestForm({ ...guestForm, city: e.target.value })} className="px-3 py-2 rounded-lg border" />
                <select value={guestForm.category} onChange={(e) => setGuestForm({ ...guestForm, category: e.target.value })} className="px-3 py-2 rounded-lg border font-semibold uppercase">
                  {SEGMENTS.filter((s) => s !== 'all').map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </div>
              <input placeholder="Room / Tent Preference (e.g. Lakeside Cottage)" value={guestForm.roomPreference} onChange={(e) => setGuestForm({ ...guestForm, roomPreference: e.target.value })} className="w-full px-3 py-2 rounded-lg border" />
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Dietary Preference" value={guestForm.dietary} onChange={(e) => setGuestForm({ ...guestForm, dietary: e.target.value })} className="px-3 py-2 rounded-lg border" />
                <input placeholder="Special Occasion" value={guestForm.specialOccasion} onChange={(e) => setGuestForm({ ...guestForm, specialOccasion: e.target.value })} className="px-3 py-2 rounded-lg border" />
              </div>
              <div className="flex gap-4">
                <label className="flex items-center gap-1.5 font-semibold">
                  <input type="checkbox" checked={guestForm.whatsappOptIn} onChange={(e) => setGuestForm({ ...guestForm, whatsappOptIn: e.target.checked })} /> WhatsApp Opt-in
                </label>
                <label className="flex items-center gap-1.5 font-semibold">
                  <input type="checkbox" checked={guestForm.marketingConsent} onChange={(e) => setGuestForm({ ...guestForm, marketingConsent: e.target.checked })} /> Marketing Consent
                </label>
              </div>
              <button type="submit" disabled={createGuestMut.isPending} className="w-full py-2.5 rounded-xl bg-[#F00018] text-white font-bold text-sm">
                Save Guest Profile
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Guest History & Preferences */}
      {selectedGuestId && guestHistoryData?.guest && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl p-6 max-w-2xl w-full space-y-4 shadow-2xl my-auto">
            <div className="flex justify-between items-center border-b pb-2">
              <div>
                <h3 className="font-bold text-slate-900">{guestHistoryData.guest.full_name}</h3>
                <div className="text-xs text-slate-500">{guestHistoryData.guest.mobile} · {guestHistoryData.guest.email || 'No email'}</div>
              </div>
              <button onClick={() => setSelectedGuestId(null)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); updateGuestMut.mutate(); }} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5 text-xs">
              <div className="font-bold text-slate-800">Guest Segment &amp; Preferences</div>
              <div className="grid sm:grid-cols-2 gap-2">
                <select value={editPrefs.category} onChange={(e) => setEditPrefs({ ...editPrefs, category: e.target.value })} className="px-2.5 py-1.5 rounded-lg border bg-white font-semibold uppercase">
                  {SEGMENTS.filter((s) => s !== 'all').map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input placeholder="Room / Tent Preference" value={editPrefs.roomPreference} onChange={(e) => setEditPrefs({ ...editPrefs, roomPreference: e.target.value })} className="px-2.5 py-1.5 rounded-lg border bg-white" />
                <input placeholder="Dietary Preference" value={editPrefs.dietary} onChange={(e) => setEditPrefs({ ...editPrefs, dietary: e.target.value })} className="px-2.5 py-1.5 rounded-lg border bg-white" />
                <input placeholder="Special Occasion" value={editPrefs.specialOccasion} onChange={(e) => setEditPrefs({ ...editPrefs, specialOccasion: e.target.value })} className="px-2.5 py-1.5 rounded-lg border bg-white" />
              </div>
              <button type="submit" disabled={updateGuestMut.isPending} className="px-3.5 py-1.5 rounded-lg bg-[#050A32] text-white font-bold">
                Update Preferences
              </button>
            </form>

            <div className="space-y-2 text-xs max-h-64 overflow-y-auto">
              <div className="font-bold text-slate-700 uppercase">Booking History ({guestHistoryData.reservations.length})</div>
              {guestHistoryData.reservations.length === 0 ? (
                <div className="text-slate-400">No reservations yet.</div>
              ) : (
                guestHistoryData.reservations.map((r: any) => (
                  <div key={r.id} className="p-2.5 rounded-lg border border-slate-100 flex justify-between">
                    <div>
                      <span className="font-mono font-bold text-slate-800">{r.booking_reference}</span>
                      <span className="text-slate-500 ml-2">{r.property_name} · {formatDate(r.check_in_date)} → {formatDate(r.check_out_date)}</span>
                    </div>
                    <span className="font-mono font-bold text-[#050A32]">{formatINR(r.total_amount)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal: New Enquiry / Lead */}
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
              className="space-y-3 text-xs"
            >
              <input required placeholder="Contact Name *" value={enqForm.contactName} onChange={(e) => setEnqForm({ ...enqForm, contactName: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <input required placeholder="Phone *" value={enqForm.phone} onChange={(e) => setEnqForm({ ...enqForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" placeholder="Est. Value (INR)" value={enqForm.estimatedValue} onChange={(e) => setEnqForm({ ...enqForm, estimatedValue: Number(e.target.value) })} className="px-3 py-2 rounded-lg border font-mono" />
                <input type="date" value={enqForm.followUpDate} onChange={(e) => setEnqForm({ ...enqForm, followUpDate: e.target.value })} className="px-3 py-2 rounded-lg border font-mono" />
              </div>
              <textarea placeholder="Enquiry details / group requirements" value={enqForm.message} onChange={(e) => setEnqForm({ ...enqForm, message: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" rows={3} />
              <button type="submit" disabled={createEnqMut.isPending} className="w-full py-2.5 rounded-xl bg-[#F00018] text-white font-semibold text-sm">
                Create Lead
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Log Feedback */}
      {feedbackOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Log Guest Feedback / Review</h3>
              <button onClick={() => setFeedbackOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createFeedbackMut.mutate(); }} className="space-y-3 text-xs">
              <select value={fbForm.guestId} onChange={(e) => setFbForm({ ...fbForm, guestId: e.target.value })} className="w-full px-3 py-2 rounded-lg border font-semibold">
                <option value="">Anonymous / Walk-in Guest</option>
                {(guestsData?.guests || []).map((g: any) => (
                  <option key={g.id} value={g.id}>{g.full_name} ({g.mobile})</option>
                ))}
              </select>
              <div>
                <label className="font-semibold text-slate-600">Rating (1–5)</label>
                <select value={fbForm.rating} onChange={(e) => setFbForm({ ...fbForm, rating: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border font-semibold mt-1">
                  {[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{r} Stars</option>)}
                </select>
              </div>
              <textarea required placeholder="Guest review / feedback comments *" value={fbForm.comments} onChange={(e) => setFbForm({ ...fbForm, comments: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" rows={3} />
              <label className="flex items-center gap-2 font-semibold text-[#F00018]">
                <input type="checkbox" checked={fbForm.isComplaint} onChange={(e) => setFbForm({ ...fbForm, isComplaint: e.target.checked })} /> Flag as Complaint for Escalation
              </label>
              <button type="submit" disabled={createFeedbackMut.isPending} className="w-full py-2.5 rounded-xl bg-[#050A32] text-white font-bold text-sm">
                Save Feedback
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: New Promotional Campaign */}
      {campaignOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl p-6 max-w-md w-full space-y-4 shadow-xl">
            <div className="flex justify-between items-center border-b pb-2">
              <h3 className="font-bold text-slate-900">Create Promotional Campaign</h3>
              <button onClick={() => setCampaignOpen(false)}><X className="w-4 h-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createCampaignMut.mutate(); }} className="space-y-3 text-xs">
              <input required placeholder="Campaign Name (e.g. Monsoon Glamping Offer) *" value={campForm.name} onChange={(e) => setCampForm({ ...campForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" />
              <div className="grid grid-cols-2 gap-2">
                <select value={campForm.channel} onChange={(e) => setCampForm({ ...campForm, channel: e.target.value })} className="px-3 py-2 rounded-lg border font-semibold uppercase">
                  <option value="whatsapp">WhatsApp</option>
                  <option value="email">Email</option>
                  <option value="sms">SMS</option>
                </select>
                <select value={campForm.targetSegment} onChange={(e) => setCampForm({ ...campForm, targetSegment: e.target.value })} className="px-3 py-2 rounded-lg border font-semibold uppercase">
                  {SEGMENTS.map((s) => <option key={s} value={s}>{s === 'all' ? 'All Segments' : s}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input placeholder="Promo Code (e.g. RUSH15)" value={campForm.promoCode} onChange={(e) => setCampForm({ ...campForm, promoCode: e.target.value.toUpperCase() })} className="px-3 py-2 rounded-lg border font-mono" />
                <input type="number" min="0" max="100" placeholder="Discount %" value={campForm.discountPercent} onChange={(e) => setCampForm({ ...campForm, discountPercent: Number(e.target.value) })} className="px-3 py-2 rounded-lg border font-mono" />
              </div>
              <textarea required placeholder="Promotional message content *" value={campForm.message} onChange={(e) => setCampForm({ ...campForm, message: e.target.value })} className="w-full px-3 py-2 rounded-lg border text-sm" rows={3} />
              <button type="submit" disabled={createCampaignMut.isPending} className="w-full py-2.5 rounded-xl bg-[#F00018] text-white font-bold text-sm">
                Save Campaign Draft
              </button>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
