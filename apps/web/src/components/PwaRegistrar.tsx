'use client';

import React, { useEffect, useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function PwaRegistrar() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showInstallBanner, setShowInstallBanner] = useState(false);
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Register Service Worker for PWA installability & offline shell
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .catch(() => {});
    }

    // 2. Listen for native install prompt (Chrome / Edge / Android)
    const onBeforeInstall = (e: Event) => {
      const dismissed = sessionStorage.getItem('pwa_install_dismissed') === '1';
      if (dismissed || window.location.pathname === '/login') return;
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setShowInstallBanner(true);
    };

    const onInstalled = () => {
      setShowInstallBanner(false);
      setDeferredPrompt(null);
    };

    // 3. Track online/offline connectivity
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    setIsOffline(!navigator.onLine);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice.catch(() => {});
    setShowInstallBanner(false);
    setDeferredPrompt(null);
  };

  return (
    <>
      {isOffline && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-2 px-4 py-2 rounded-full bg-amber-500 text-white text-xs font-bold shadow-lg no-print">
          <WifiOff className="w-3.5 h-3.5" /> Offline — Live sync paused
        </div>
      )}

      {showInstallBanner && deferredPrompt && (
        <div className="fixed bottom-20 lg:bottom-16 right-4 z-50 max-w-xs bg-[#050A32] text-white rounded-2xl border border-white/15 shadow-2xl p-4 flex items-center gap-3 no-print">
          <img
            src="/icons/icon-192.png"
            alt="Red Rush OS"
            className="w-10 h-10 rounded-xl shrink-0 object-contain bg-white/10 p-1"
          />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold leading-tight">Install Red Rush OS</div>
            <div className="text-[11px] text-slate-300 truncate">Add to home screen for instant access</div>
          </div>
          <button
            type="button"
            onClick={handleInstall}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#F00018] hover:bg-[#d10015] text-white text-[11px] font-bold shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> Install
          </button>
          <button
            type="button"
            aria-label="Dismiss install banner"
            onClick={() => {
              sessionStorage.setItem('pwa_install_dismissed', '1');
              setShowInstallBanner(false);
            }}
            className="text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </>
  );
}
