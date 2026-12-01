'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, PartyPopper, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type GoalStep = {
  id: string;
  title: string;
  /** One line on why or how, shown on the next step to do. */
  hint?: string;
  done: boolean;
  action?: { label: string; href?: string; onClick?: () => void | Promise<void> };
};

/**
 * A goal turned into a short checklist: a segmented ring that fills as steps
 * are done, the next step highlighted with its Start button, and finished
 * steps folded into a "Completed" list. Steps that complete while the page is
 * open glide into the completed list with a check pop.
 */
export function GoalChecklist({
  title,
  steps,
  doneTitle = "You're all set",
  doneHint,
  dismissKey,
  className,
}: {
  title: string;
  steps: GoalStep[];
  doneTitle?: string;
  doneHint?: string;
  /** When set, a finished checklist can be hidden for good on this device. */
  dismissKey?: string;
  className?: string;
}) {
  const pending = steps.filter((step) => !step.done);
  const completed = steps.filter((step) => step.done);
  const allDone = pending.length === 0;
  const [showCompleted, setShowCompleted] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);

  // Remember which steps were already done, so only fresh completions animate.
  const seenDone = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  if (seenDone.current) {
    for (const step of completed) if (!seenDone.current.has(step.id)) fresh.add(step.id);
  }
  useEffect(() => {
    seenDone.current = new Set(completed.map((step) => step.id));
  });

  useEffect(() => {
    if (!dismissKey) return;
    try {
      setHidden(window.localStorage.getItem(dismissKey) === '1');
    } catch {
      // Storage blocked: just keep showing it.
    }
  }, [dismissKey]);

  if (hidden && allDone) return null;

  async function run(step: GoalStep) {
    if (!step.action?.onClick) return;
    setBusyId(step.id);
    try {
      await step.action.onClick();
    } finally {
      setBusyId(null);
    }
  }

  function dismiss() {
    setHidden(true);
    if (!dismissKey) return;
    try {
      window.localStorage.setItem(dismissKey, '1');
    } catch {
      // Hidden for this visit only.
    }
  }

  return (
    <section
      aria-label={title}
      className={cn('animate-fade-up rounded-2xl border border-navy/[0.08] bg-white p-4 shadow-card sm:p-5', className)}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-navy">{allDone ? doneTitle : title}</h2>
          <p className="mt-0.5 text-sm text-ink-muted">
            {allDone && doneHint ? doneHint : `${completed.length} of ${steps.length} complete`}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <ProgressRing total={steps.length} done={completed.length} />
          {allDone && dismissKey ? (
            <button
              type="button"
              onClick={dismiss}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-navy-50"
              aria-label="Hide this checklist"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </div>

      {allDone ? (
        <p className="mt-4 flex animate-scale-in items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-sm font-medium text-emerald-800">
          <PartyPopper className="h-4 w-4 shrink-0" aria-hidden />
          Every step is done.
        </p>
      ) : (
        <ul className="mt-4 space-y-1">
          {pending.map((step, index) => {
            const next = index === 0;
            return (
              <li
                key={step.id}
                className={cn(
                  'flex items-center gap-3 rounded-xl px-3 py-3 transition-colors duration-300',
                  next && 'bg-navy-50',
                )}
              >
                <span
                  aria-hidden
                  className="h-5 w-5 shrink-0 rounded-full border-2 border-dashed border-navy/25"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-navy">{step.title}</p>
                  {next && step.hint ? (
                    <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{step.hint}</p>
                  ) : null}
                </div>
                {step.action ? (
                  <StepAction
                    step={step}
                    primary={next}
                    busy={busyId === step.id}
                    onRun={() => void run(step)}
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {completed.length > 0 ? (
        <div className="mt-3 border-t border-navy/[0.06] pt-2">
          <button
            type="button"
            onClick={() => setShowCompleted((value) => !value)}
            aria-expanded={showCompleted || fresh.size > 0}
            className="flex min-h-9 items-center gap-1 text-sm text-ink-muted transition-colors hover:text-navy"
          >
            Completed ({completed.length})
            <ChevronDown
              className={cn(
                'h-4 w-4 transition-transform duration-300',
                (showCompleted || fresh.size > 0) && 'rotate-180',
              )}
              aria-hidden
            />
          </button>
          <div
            className={cn(
              'grid transition-[grid-template-rows] duration-300',
              showCompleted || fresh.size > 0 ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
            )}
            style={{ transitionTimingFunction: 'var(--ease-out-soft)' }}
          >
            <ul className="space-y-0.5 overflow-hidden">
              {completed.map((step) => (
                <li
                  key={step.id}
                  className={cn('flex items-center gap-3 px-3 py-2', fresh.has(step.id) && 'animate-fade-up')}
                >
                  <span
                    className={cn(
                      'flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white',
                      fresh.has(step.id) && 'tab-icon-pop',
                    )}
                    aria-hidden
                  >
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <p className="text-sm text-ink-muted">{step.title}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </section>
  );
}

function StepAction({
  step,
  primary,
  busy,
  onRun,
}: {
  step: GoalStep;
  primary: boolean;
  busy: boolean;
  onRun: () => void;
}) {
  const className = cn(
    'inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-xs font-semibold transition-[transform,background-color] duration-150 active:scale-95',
    primary ? 'bg-navy text-white hover:bg-navy-800' : 'border border-navy/15 bg-white text-navy hover:bg-navy-50',
  );
  if (step.action?.href) {
    return (
      <Link href={step.action.href} className={className}>
        {step.action.label}
      </Link>
    );
  }
  return (
    <button type="button" onClick={onRun} disabled={busy} className={cn(className, busy && 'opacity-60')}>
      {busy ? '…' : step.action?.label}
    </button>
  );
}

/** A ring split into one segment per step; segments turn green as steps finish. */
function ProgressRing({ total, done }: { total: number; done: number }) {
  const size = 40;
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = total > 1 ? 4 : 0;
  const segment = circumference / total - gap;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className="-rotate-90"
      role="img"
      aria-label={`${done} of ${total} steps complete`}
    >
      {Array.from({ length: total }).map((_, index) => (
        <circle
          key={index}
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${segment} ${circumference - segment}`}
          strokeDashoffset={-index * (segment + gap)}
          className={cn(
            'transition-[stroke] duration-500',
            index < done ? 'stroke-emerald-500' : 'stroke-navy/10',
          )}
          style={{ transitionDelay: `${index * 60}ms` }}
        />
      ))}
    </svg>
  );
}
