'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { cn } from '@/lib/utils';
import { type ThemePreference, useThemePreference } from '@/lib/theme';

const OPTIONS: { value: ThemePreference; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Auto', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
];

/** Appearance: follow the phone, or always light, or always dark. */
export function ThemeSwitch() {
  const { preference, setPreference } = useThemePreference();
  const index = OPTIONS.findIndex((option) => option.value === preference);

  return (
    <div>
      <p className="eyebrow mb-1.5">Appearance</p>
      <div
        role="radiogroup"
        aria-label="Appearance"
        className="relative grid grid-cols-3 rounded-full border border-navy/10 bg-navy-50 p-1"
      >
        <span
          aria-hidden
          className="glass-lens tab-lens-track pointer-events-none absolute inset-y-1 left-1 rounded-full"
          style={{ width: 'calc((100% - 8px) / 3)', transform: `translateX(${index * 100}%)` }}
        />
        {OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = option.value === preference;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => setPreference(option.value)}
              className={cn(
                'relative flex min-h-10 items-center justify-center gap-1.5 rounded-full text-xs transition-[color,transform] duration-200 active:scale-95',
                active ? 'font-semibold text-navy' : 'font-medium text-navy/60',
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
