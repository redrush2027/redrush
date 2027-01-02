'use client';

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiFetch, getStoredToken, setStoredTokens, clearStoredTokens } from './api';

export interface PropertyInfo {
  id: string;
  name: string;
  code: string;
  property_type: string;
  logo_url: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  checkin_time: string;
  checkout_time: string;
  currency: string;
  theme_config?: { primaryColor?: string; accentColor?: string; logoUrl?: string };
}

export interface UserSession {
  id: string;
  email: string;
  fullName: string;
  isSuperAdmin: boolean;
  lastPropertyId: string | null;
  featureFlags?: Record<string, boolean>;
  organization: {
    id: string;
    name: string;
    gstin: string;
    logoUrl: string | null;
    themeConfig?: { primaryColor?: string; accentColor?: string; logoUrl?: string };
  };
  roles: Array<{ slug: string; name: string }>;
  permissions: string[];
  accessAllProperties: boolean;
  properties: PropertyInfo[];
}

interface AuthContextValue {
  user: UserSession | null;
  loading: boolean;
  selectedPropertyId: string; // 'all' or property UUID
  activeProperty: PropertyInfo | null;
  setSelectedPropertyId: (id: string) => void;
  login: (email: string, password: string, portal?: 'tenant' | 'superadmin') => Promise<UserSession>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  hasPermission: (code: string) => boolean;
  isFeatureEnabled: (featureKey: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedPropertyId, setSelectedPropertyIdState] = useState<string>('all');

  const loadMe = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const me = await apiFetch<UserSession>('/auth/me');
      setUser(me);
      if (me.accessAllProperties) {
        setSelectedPropertyIdState(me.lastPropertyId || 'all');
      } else if (me.properties.length > 0) {
        setSelectedPropertyIdState(me.properties[0].id);
      }
    } catch {
      clearStoredTokens();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMe();
  }, [loadMe]);

  const setSelectedPropertyId = useCallback(
    (id: string) => {
      setSelectedPropertyIdState(id);
      if (user) {
        apiFetch('/auth/preferences', {
          method: 'PATCH',
          body: { lastPropertyId: id === 'all' ? null : id },
        }).catch(() => {});
      }
    },
    [user],
  );

  const login = useCallback(async (email: string, password: string, portal?: 'tenant' | 'superadmin'): Promise<UserSession> => {
    const res = await apiFetch<{ accessToken: string; refreshToken: string; user: UserSession }>(
      '/auth/login',
      { method: 'POST', body: { email, password, portal }, auth: false },
    );
    setStoredTokens(res.accessToken, res.refreshToken);
    setUser(res.user);
    if (res.user.accessAllProperties) {
      setSelectedPropertyIdState(res.user.lastPropertyId || 'all');
    } else if (res.user.properties.length > 0) {
      setSelectedPropertyIdState(res.user.properties[0].id);
    }
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {}
    clearStoredTokens();
    setUser(null);
    if (typeof window !== 'undefined') window.location.href = '/login';
  }, []);

  const hasPermission = useCallback(
    (code: string) => {
      if (!user) return false;
      if (user.isSuperAdmin || user.roles.some((r) => r.slug === 'org_owner')) return true;
      return user.permissions.includes(code);
    },
    [user],
  );

  const isFeatureEnabled = useCallback(
    (featureKey: string) => {
      if (!user) return false;
      if (featureKey === 'settings') return true;
      const flags = user.featureFlags || {};
      return flags[featureKey] !== false;
    },
    [user],
  );

  const activeProperty =
    user?.properties.find((p) => p.id === selectedPropertyId) || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        selectedPropertyId,
        activeProperty,
        setSelectedPropertyId,
        login,
        logout,
        refreshMe: loadMe,
        hasPermission,
        isFeatureEnabled,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
