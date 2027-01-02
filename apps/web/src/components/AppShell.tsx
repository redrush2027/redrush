'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth-context';
import { apiFetch, API_BASE, getStoredToken } from '@/lib/api';
import {
  LayoutDashboard,
  CalendarCheck,
  CalendarDays,
  ConciergeBell,
  BedDouble,
  ShoppingBag,
  ChefHat,
  Package,
  Users,
  UserCheck,
  BarChart3,
  Settings,
  Search,
  Plus,
  Bell,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Building2,
  ExternalLink,
  X,
  Menu,
  Sparkles,
  Tent,
  Compass,
  LayoutGrid,
  Globe2,
  Landmark,
  Banknote,
} from 'lucide-react';

const NAV_ITEMS = [
  { label: 'Overview', href: '/', icon: LayoutDashboard, perms: ['dashboard:view'], featureKey: 'dashboard' },
  { label: 'Cashier Desk', href: '/cashier', icon: Banknote, perms: ['pos:view', 'dashboard:financial_visibility'], featureKey: 'cashier' },
  { label: 'Visual Status Board', href: '/board', icon: LayoutGrid, perms: ['pms:view', 'housekeeping:view'], featureKey: 'visual_board' },
  { label: 'Reservations', href: '/reservations', icon: CalendarCheck, perms: ['pms:view'], featureKey: 'reservations' },
  { label: 'Booking Calendar', href: '/calendar', icon: CalendarDays, perms: ['pms:view'], featureKey: 'calendar' },
  { label: 'Front Desk', href: '/front-desk', icon: ConciergeBell, perms: ['pms:view'], featureKey: 'front_desk' },
  { label: 'Accommodation Mgmt', href: '/rooms', icon: BedDouble, perms: ['pms:view', 'housekeeping:view'], featureKey: 'rooms' },
  { label: 'Tents & Glamping', href: '/tents', icon: Tent, perms: ['pms:view'], featureKey: 'tents' },
  { label: 'Activities & Slots', href: '/activities', icon: Compass, perms: ['pms:view'], featureKey: 'activities' },
  { label: 'Yield, OTA & Ops', href: '/operations', icon: Globe2, perms: ['pms:view'], featureKey: 'operations' },
  { label: 'POS & Billing', href: '/pos', icon: ShoppingBag, perms: ['pos:view'], featureKey: 'pos' },
  { label: 'Kitchen Display', href: '/kitchen', icon: ChefHat, perms: ['kot:view'], featureKey: 'kitchen' },
  { label: 'Inventory & Store', href: '/inventory', icon: Package, perms: ['inventory:view'], featureKey: 'inventory' },
  { label: 'Accounting & Cash Flow', href: '/accounting', icon: Landmark, perms: ['reports:view', 'dashboard:financial_visibility'], featureKey: 'reports' },
  { label: 'Guests & CRM', href: '/crm', icon: Users, perms: ['crm:view'], featureKey: 'crm' },
  { label: 'Employees & HR', href: '/hr', icon: UserCheck, perms: ['hrms:view'], featureKey: 'hr' },
  { label: 'Reports & Analytics', href: '/reports', icon: BarChart3, perms: ['reports:view'], featureKey: 'reports' },
  { label: 'Settings', href: '/settings', icon: Settings, perms: ['settings:view'], featureKey: 'settings' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { user, loading, selectedPropertyId, activeProperty, setSelectedPropertyId, logout, refreshMe, hasPermission, isFeatureEnabled } =
    useAuth();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<any[]>([]);

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/login');
    }
  }, [loading, user, router]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setQuickCreateOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!user) return;
    apiFetch<{ notifications: any[] }>('/notifications')
      .then((res) => setNotifications(res.notifications || []))
      .catch(() => {});
  }, [user, pathname]);

  // G4: Real-Time Server-Sent Events (SSE) Push Sync across all staff devices
  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`${API_BASE}/events/stream?token=${encodeURIComponent(token)}`);
    es.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'feature_flags') {
          refreshMe();
        } else {
          qc.invalidateQueries({ queryKey: ['visual-board'] });
          qc.invalidateQueries({ queryKey: ['kot-orders'] });
          qc.invalidateQueries({ queryKey: ['dashboard-summary'] });
          qc.invalidateQueries({ queryKey: ['front-desk-res'] });
          qc.invalidateQueries({ queryKey: ['reservations'] });
          qc.invalidateQueries({ queryKey: ['glamping-overview'] });
        }
      } catch {}
    };
    return () => es.close();
  }, [user, qc, refreshMe]);

  useEffect(() => {
    if (!searchOpen || searchQuery.trim().length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiFetch(`/search?q=${encodeURIComponent(searchQuery)}&propertyId=${selectedPropertyId}`)
        .then(setSearchResults)
        .catch(() => {});
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen, selectedPropertyId]);

  if (loading || !user) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#050A32] text-white">
        <div className="text-center space-y-3">
          <img
            src="/brands/red-rush/red-rush-original.png"
            alt="Red Rush Adventure Resort"
            className="h-16 mx-auto object-contain"
          />
          <p className="text-sm text-slate-300">Loading Rentcot Resort OS...</p>
        </div>
      </div>
    );
  }

  const visibleNav = NAV_ITEMS.filter(
    (item) => item.perms.some((p) => hasPermission(p)) && isFeatureEnabled(item.featureKey),
  );
  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="min-h-screen flex bg-[#F5F6FA] text-slate-900 overflow-x-clip">
      {/* Desktop Sidebar — fixed 100vh so top brand & bottom actions never scroll out of view */}
      <aside
        className={`hidden lg:flex flex-col fixed inset-y-0 left-0 z-40 bg-[#050A32] text-white transition-all duration-200 shrink-0 no-print ${
          collapsed ? 'w-[76px]' : 'w-[260px]'
        }`}
      >
        {/* Brand Header: Official Red Rush Logo */}
        <div className="h-16 px-3 flex items-center justify-between border-b border-white/10">
          {!collapsed ? (
            <Link href="/" className="flex items-center gap-2.5 min-w-0">
              <img
                src="/brands/red-rush/red-rush-original.png"
                alt="Red Rush Adventure Resort"
                className="h-10 w-auto object-contain"
              />
            </Link>
          ) : (
            <Link href="/" className="mx-auto">
              <img
                src="/brands/red-rush/red-rush-favicon.png"
                alt="Red Rush"
                className="h-9 w-9 rounded object-contain"
              />
            </Link>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-1">
          {visibleNav.map((item) => {
            const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? 'bg-[#F00018] text-white shadow-sm'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
                title={collapsed ? item.label : undefined}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Direct Booking Engine Shortcut + Platform Attribution (Brand Separation) */}
        <div className="p-3 border-t border-white/10 space-y-2">
          <Link
            href="/book"
            target="_blank"
            className="flex items-center justify-center gap-2 w-full px-3 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white transition"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Direct Booking Engine</span>}
          </Link>
          {!collapsed && (
            <div className="flex items-center justify-between px-1 pt-1 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <Sparkles className="w-3 h-3 text-cyan-400" />
                Powered by <strong className="text-slate-200">Rentcot OS</strong>
              </span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/20 text-cyan-300">v2.0</span>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ${
          collapsed ? 'lg:pl-[76px]' : 'lg:pl-[260px]'
        }`}
      >
        {/* Top Header: Solid Navy Native App Bar on Mobile/Tablet, Clean White Bar on Desktop */}
        <header className="h-14 lg:h-16 bg-[#050A32] text-white lg:bg-white lg:text-slate-900 border-b border-white/10 lg:border-slate-200 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sticky top-0 z-40 shadow-sm lg:shadow-none no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-xl bg-white/10 hover:bg-white/15 text-white shrink-0"
              aria-label="Open Menu"
            >
              <Menu className="w-5 h-5" />
            </button>

            <img
              src="/brands/red-rush/red-rush-favicon.png"
              alt="Red Rush"
              className="lg:hidden h-8 w-8 rounded-lg object-contain shrink-0"
            />

            {/* Property Switcher */}
            <div className="flex items-center gap-2 bg-white/10 lg:bg-slate-50 border border-white/15 lg:border-slate-200 rounded-xl px-2.5 lg:px-3 py-1 lg:py-1.5 min-w-0 max-w-[220px] sm:max-w-[340px] lg:max-w-none">
              <Building2 className="w-4 h-4 text-cyan-300 lg:text-[#050A32] shrink-0 hidden sm:block" />
              <div className="flex flex-col min-w-0">
                <select
                  aria-label="Active Property Selector"
                  value={selectedPropertyId}
                  onChange={(e) => setSelectedPropertyId(e.target.value)}
                  className="bg-transparent text-xs sm:text-sm font-semibold text-white lg:text-slate-900 focus:outline-none cursor-pointer w-auto lg:min-w-[260px] pr-2"
                >
                  {user.accessAllProperties && (
                    <option value="all" className="text-slate-900">All Properties — {user.organization.name}</option>
                  )}
                  {user.properties.map((p) => (
                    <option key={p.id} value={p.id} className="text-slate-900">
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
                <span className="text-[10px] text-slate-300 lg:text-slate-500 truncate hidden xl:block">
                  {activeProperty
                    ? `${activeProperty.city || 'Vikarabad'}, ${activeProperty.state || 'Telangana'}`
                    : 'Consolidated Multi-Property View · Vikarabad, TS'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            {/* Global Search Trigger */}
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 p-2 xl:px-3 xl:py-2 rounded-xl lg:rounded-lg border border-white/15 lg:border-slate-200 bg-white/10 lg:bg-slate-50 hover:bg-white/20 lg:hover:bg-slate-100 text-sm text-white lg:text-slate-500 transition"
              aria-label="Global Search"
            >
              <Search className="w-4 h-4" />
              <span className="hidden xl:inline">Search guests, bookings, rooms...</span>
              <kbd className="hidden xl:inline text-[11px] font-mono bg-white border border-slate-200 px-1.5 py-0.5 rounded">
                ⌘K
              </kbd>
            </button>

            {/* Quick Create Dropdown */}
            <div className="relative">
              <button
                onClick={() => setQuickCreateOpen(!quickCreateOpen)}
                className="flex items-center gap-1.5 p-2 sm:px-3 sm:py-2 rounded-xl lg:rounded-lg bg-[#F00018] hover:bg-[#d10015] text-white text-xs sm:text-sm font-semibold shadow-sm transition"
                aria-label="Quick Create"
              >
                <Plus className="w-4 h-4" />
                <span className="hidden sm:inline">Create</span>
              </button>
              {quickCreateOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-lg border border-slate-200 py-1.5 z-50">
                  {[
                    { label: 'New Reservation / Walk-in', href: '/reservations?new=1' },
                    { label: 'New POS Order / Bill', href: '/pos' },
                    { label: 'New Guest Profile', href: '/crm?new=guest' },
                    { label: 'New CRM Enquiry / Lead', href: '/crm?new=enquiry' },
                    { label: 'Inventory Stock Entry', href: '/inventory?new=tx' },
                    { label: 'Add Employee', href: '/hr?new=employee' },
                  ].map((act) => (
                    <Link
                      key={act.label}
                      href={act.href}
                      onClick={() => setQuickCreateOpen(false)}
                      className="block px-4 py-2 text-sm text-slate-700 hover:bg-slate-50 hover:text-[#050A32]"
                    >
                      {act.label}
                    </Link>
                  ))}
                </div>
              )}
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                onClick={() => setNotifOpen(!notifOpen)}
                className="relative p-2 rounded-xl lg:rounded-lg border border-white/15 lg:border-slate-200 bg-white/10 lg:bg-transparent hover:bg-white/20 lg:hover:bg-slate-50 text-white lg:text-slate-600"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#F00018] text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-lg border border-slate-200 p-3 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <span className="text-sm font-semibold text-slate-900">Notifications</span>
                    <button onClick={() => setNotifOpen(false)} className="text-slate-400 hover:text-slate-600">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 mt-1">
                    {notifications.length === 0 ? (
                      <p className="text-xs text-slate-500 py-6 text-center">All caught up! No alerts.</p>
                    ) : (
                      notifications.slice(0, 8).map((n) => (
                        <Link
                          key={n.id}
                          href={n.link_url || '/'}
                          onClick={() => {
                            setNotifOpen(false);
                            apiFetch(`/notifications/${n.id}/read`, { method: 'PATCH' }).catch(() => {});
                          }}
                          className="block py-2.5 hover:bg-slate-50 px-1 rounded"
                        >
                          <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                          <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile + Logout */}
            <div className="flex items-center gap-2 pl-1.5 lg:pl-2 border-l border-white/15 lg:border-slate-200">
              <div className="hidden xl:block text-right">
                <p className="text-xs font-semibold text-slate-900 leading-tight">{user.fullName}</p>
                <p className="text-[11px] text-slate-500 leading-tight">
                  {user.roles[0]?.name || 'Staff'}
                </p>
              </div>
              <button
                onClick={logout}
                className="p-2 rounded-xl lg:rounded-lg text-slate-200 lg:text-slate-500 hover:bg-white/15 lg:hover:bg-red-50 hover:text-white lg:hover:text-[#F00018] transition"
                title="Sign out"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Page Workspace — generous bottom clearance across mobile, tablet, and desktop so content NEVER overlaps bottom menu bar */}
        <main className="flex-1 min-w-0 p-3.5 sm:p-5 lg:p-6 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-28 max-w-[1600px] w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative w-72 bg-[#050A32] text-white flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <img src="/brands/red-rush/red-rush-original.png" alt="Red Rush" className="h-9 object-contain" />
              <button onClick={() => setMobileMenuOpen(false)} className="p-1.5 text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      active ? 'bg-[#F00018] text-white' : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        </div>
      )}

      {/* Persistent Bottom Quick-Switch Menu Bar on Mobile/Tablet */}
      <nav
        aria-label="Quick Module Bottom Menu Bar"
        className="lg:hidden fixed bottom-0 right-0 left-0 bg-white/95 backdrop-blur-md border-t border-slate-200 flex justify-around items-center h-16 px-1 sm:px-3 pb-[env(safe-area-inset-bottom)] z-40 no-print shadow-[0_-6px_20px_rgba(5,10,50,0.08)] transition-all duration-200"
      >
        {(() => {
          const priorityOrder = ['/', '/cashier', '/board', '/reservations', '/front-desk', '/tents', '/rooms', '/pos', '/kitchen', '/inventory', '/accounting', '/crm', '/hr', '/reports', '/settings'];
          const shortLabels: Record<string, string> = {
            '/': 'Overview',
            '/cashier': 'Cashier',
            '/board': 'Board',
            '/reservations': 'Bookings',
            '/front-desk': 'Front Desk',
            '/tents': 'Tents',
            '/rooms': 'Rooms',
            '/pos': 'POS',
            '/kitchen': 'Kitchen',
            '/inventory': 'Inventory',
            '/accounting': 'Accounts',
            '/crm': 'CRM',
            '/hr': 'HR',
            '/reports': 'Reports',
            '/settings': 'Settings',
          };
          const prioritized = [
            ...priorityOrder
              .map((href) => visibleNav.find((n) => n.href === href))
              .filter((n): n is (typeof visibleNav)[number] => Boolean(n)),
            ...visibleNav.filter((n) => !priorityOrder.includes(n.href)),
          ];
          // Show up to 4 + More on mobile, up to 7 quick-switch modules cleanly on tablet/desktop
          return prioritized.slice(0, 7).map((item, idx) => {
            const Icon = item.icon;
            const active = pathname === item.href || (item.href !== '/' && pathname.startsWith(item.href));
            const hideOnSmallMobile = idx >= 4 ? 'hidden sm:flex' : 'flex';
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`relative ${hideOnSmallMobile} flex-col lg:flex-row items-center justify-center flex-1 h-full gap-0.5 lg:gap-1.5 px-1 text-[11px] lg:text-xs font-semibold whitespace-nowrap transition ${
                  active ? 'text-[#F00018]' : 'text-slate-600 hover:text-[#050A32] active:bg-slate-50'
                }`}
              >
                {active && (
                  <span className="absolute top-0 w-10 lg:w-14 h-0.5 rounded-full bg-[#F00018]" />
                )}
                <Icon className="w-4 h-4 sm:w-5 sm:h-5 lg:w-4 lg:h-4 shrink-0" />
                <span className="truncate max-w-[72px] sm:max-w-none">{shortLabels[item.href] || item.label}</span>
              </Link>
            );
          });
        })()}
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          className="flex lg:hidden flex-col items-center justify-center flex-1 h-full gap-0.5 px-1.5 text-[11px] font-semibold text-slate-600 hover:text-[#050A32]"
        >
          <Menu className="w-5 h-5" />
          <span>More</span>
        </button>
      </nav>

      {/* Global Search Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-slate-900/50 backdrop-blur-xs">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200">
              <Search className="w-5 h-5 text-slate-400" />
              <input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search guests, phone numbers, booking refs, rooms, invoices, inventory, employees..."
                className="flex-1 text-sm focus:outline-none"
              />
              <button onClick={() => setSearchOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="max-h-96 overflow-y-auto p-4 space-y-4">
              {!searchResults ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Type at least 2 characters to search across all modules.
                </p>
              ) : (
                <>
                  {searchResults.reservations?.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Reservations</h4>
                      {searchResults.reservations.map((r: any) => (
                        <Link
                          key={r.id}
                          href="/reservations"
                          onClick={() => setSearchOpen(false)}
                          className="flex items-center justify-between py-2 px-2.5 rounded-lg hover:bg-slate-50 text-sm"
                        >
                          <span className="font-mono font-semibold text-[#050A32]">{r.booking_reference}</span>
                          <span className="text-slate-600">{r.guest_name}</span>
                          <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100">{r.status}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.guests?.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Guests</h4>
                      {searchResults.guests.map((g: any) => (
                        <Link
                          key={g.id}
                          href="/crm"
                          onClick={() => setSearchOpen(false)}
                          className="flex items-center justify-between py-2 px-2.5 rounded-lg hover:bg-slate-50 text-sm"
                        >
                          <span className="font-medium text-slate-900">{g.full_name}</span>
                          <span className="text-xs text-slate-500">{g.mobile}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.rooms?.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Rooms</h4>
                      {searchResults.rooms.map((rm: any) => (
                        <Link
                          key={rm.id}
                          href="/rooms"
                          onClick={() => setSearchOpen(false)}
                          className="flex items-center justify-between py-2 px-2.5 rounded-lg hover:bg-slate-50 text-sm"
                        >
                          <span className="font-mono font-semibold">{rm.room_number}</span>
                          <span className="text-slate-600">{rm.name}</span>
                          <span className="text-xs text-slate-500">{rm.operational_status}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.inventory?.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Inventory</h4>
                      {searchResults.inventory.map((i: any) => (
                        <Link
                          key={i.id}
                          href="/inventory"
                          onClick={() => setSearchOpen(false)}
                          className="flex items-center justify-between py-2 px-2.5 rounded-lg hover:bg-slate-50 text-sm"
                        >
                          <span className="font-medium">{i.name}</span>
                          <span className="text-xs font-mono text-slate-500">
                            {i.current_stock} {i.unit}
                          </span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {searchResults.employees?.length > 0 && (
                    <div>
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Employees</h4>
                      {searchResults.employees.map((e: any) => (
                        <Link
                          key={e.id}
                          href="/hr"
                          onClick={() => setSearchOpen(false)}
                          className="flex items-center justify-between py-2 px-2.5 rounded-lg hover:bg-slate-50 text-sm"
                        >
                          <span className="font-medium">{e.full_name}</span>
                          <span className="text-xs text-slate-500">{e.employee_code}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
