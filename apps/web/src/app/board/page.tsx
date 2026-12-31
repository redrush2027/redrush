'use client';

import React from 'react';
import { AppShell } from '@/components/AppShell';
import { VisualUnitBoard } from '@/components/VisualUnitBoard';
import { LayoutGrid } from 'lucide-react';

export default function VisualBoardPage() {
  return (
    <AppShell>
      <div className="space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 flex items-center gap-2">
            <LayoutGrid className="w-6 h-6 text-[#F00018]" /> Live Visual Property &amp; Tent Status Board
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            Instant color-coded status map for all rooms, cottages, villas, and tents. Hover on desktop or tap on mobile for live guest details &amp; quick actions.
          </p>
        </div>
        <VisualUnitBoard />
      </div>
    </AppShell>
  );
}
