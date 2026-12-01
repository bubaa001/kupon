'use client';

import type { CSSProperties } from 'react';
import { Toaster } from 'sonner';

export function AppToaster() {
  return (
    <Toaster
      position="top-center"
      richColors
      closeButton
      style={{ '--normal-bg': 'rgb(255 255 255 / 0.78)' } as CSSProperties}
      toastOptions={{
        classNames: {
          toast: 'glass-toast rounded-2xl border border-white/70 shadow-lift font-sans',
          title: 'text-sm font-semibold',
          description: 'text-xs text-slate-500',
        },
      }}
    />
  );
}
