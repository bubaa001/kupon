'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, Clock3, Minus, PartyPopper, Plus, X } from 'lucide-react';
import { cn } from '@/lib/utils';

export type GoalStep = {
  id: string;
  title: string;
  /** One line on why or how, shown on the next step to do. */
  hint?: string;
  done: boolean;
  action?: {
    label: string;
    href?: string;
    onClick?: () => void | Promise<void>;
    /** quiet: a plain text button, for secondary choices such as Cancel. */
    variant?: 'quiet';
  };
  /** Rough effort, e.g. "1 min". Shown on the next step. */
  eta?: string;
  /** Optional steps can be skipped; the skip is remembered on this device. */
  optional?: boolean;
};

/** How long a finished step stays in place (tick, then fold away) before it moves. */
const LEAVE_MS = 520;
/** How long a just-arrived step keeps its highlight in the Completed list. */
const ARRIVE_MS = 1400;

/**
 * A goal turned into a short animated checklist.
 *
 * When a step is finished: its circle fills with a tick, the row folds away,
 * the step drops into "Completed" (which opens to show it arrive), the count
 * ticks up, the next ring segment draws itself in, and the next step lights up.
 * When everything is done the ring pulses and a celebration line pops in.
 */
export function GoalChecklist({
  title,
  steps,
  header,
  subtitle,
  minimisable = true,
  doneTitle = "You're all set",
  doneHint,
  dismissKey,
  className,
}: {
  title: string;
  steps: GoalStep[];
  doneTitle?: string;
  doneHint?: string;
  /**
   * Device memory for this checklist: hiding it when finished, skipped
   * optional steps and the minimised state.
   */
  dismissKey?: string;
  className?: string;
  /** Shown above the title, e.g. the dish and cafeteria of an order. */
  header?: React.ReactNode;
  /** Small line under the title instead of "2 of 4 complete" (the count stays in the ring). */
  subtitle?: React.ReactNode;
  /** Live orders should always stay open, so minimising can be turned off. */
  minimisable?: boolean;
}) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [minimised, setMinimised] = useState(false);
  useEffect(() => {
    if (!dismissKey) return;
    try {
      setSkipped(JSON.parse(window.localStorage.getItem(`${dismissKey}:skipped`) ?? '[]'));
      setMinimised(window.localStorage.getItem(`${dismissKey}:min`) === '1');
    } catch {
      // Storage blocked: start fresh.
    }
  }, [dismissKey]);
  function remember(key: string, value: string) {
    if (!dismissKey) return;
    try {
      window.localStorage.setItem(`${dismissKey}:${key}`, value);
    } catch {
      // Remembered for this visit only.
    }
  }
  // A skipped optional step counts as done.
  steps = steps.map((step) => (step.optional && skipped.includes(step.id) ? { ...step, done: true } : step));

  const [showCompleted, setShowCompleted] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [leaving, setLeaving] = useState<string[]>([]);
  const [arrived, setArrived] = useState<string[]>([]);
  const [celebrate, setCelebrate] = useState(false);
  const totalSteps = steps.length;

  // Spot steps that just became done, and play their move.
  const doneKey = steps
    .filter((step) => step.done)
    .map((step) => step.id)
    .join(',');
  const previousDone = useRef<Set<string> | null>(null);
  useEffect(() => {
    const now = new Set(doneKey ? doneKey.split(',') : []);
    const before = previousDone.current;
    previousDone.current = now;
    if (!before) return; // first render: no animation for steps already done
    const fresh = [...now].filter((id) => !before.has(id));
    if (fresh.length === 0) return;
    // Browsers only allow vibration after the person has tapped the page.
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if ('vibrate' in navigator && (activation?.hasBeenActive ?? true)) navigator.vibrate(12);
    let partyStart: number | undefined;
    let partyEnd: number | undefined;
    if (now.size === totalSteps) {
      // The goal was just reached while watching: celebrate once the last row lands.
      partyStart = window.setTimeout(() => setCelebrate(true), LEAVE_MS);
      partyEnd = window.setTimeout(() => setCelebrate(false), LEAVE_MS + 1800);
    }
    setLeaving((list) => [...list, ...fresh]);
    const moveTimer = window.setTimeout(() => {
      setLeaving((list) => list.filter((id) => !fresh.includes(id)));
      setArrived((list) => [...list, ...fresh]);
    }, LEAVE_MS);
    const settleTimer = window.setTimeout(() => {
      setArrived((list) => list.filter((id) => !fresh.includes(id)));
    }, LEAVE_MS + ARRIVE_MS);
    return () => {
      window.clearTimeout(moveTimer);
      window.clearTimeout(settleTimer);
      window.clearTimeout(partyStart);
      window.clearTimeout(partyEnd);
    };
  }, [doneKey, totalSteps]);

  useEffect(() => {
    if (!dismissKey) return;
    try {
      setHidden(window.localStorage.getItem(dismissKey) === '1');
    } catch {
      // Storage blocked: just keep showing it.
    }
  }, [dismissKey]);

  const isLeaving = (step: GoalStep) => leaving.includes(step.id);
  const pending = steps.filter((step) => !step.done || isLeaving(step));
  const completed = steps.filter((step) => step.done && !isLeaving(step));
  const nextId = pending.find((step) => !isLeaving(step))?.id ?? null;
  const allDone = completed.length === steps.length;
  const completedOpen = showCompleted || arrived.length > 0;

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
      {header ? <div className="mb-4">{header}</div> : null}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 key={allDone ? 'done' : 'open'} className="animate-fade-up text-base font-semibold text-navy">
            {allDone ? doneTitle : title}
          </h2>
          <p className="mt-0.5 text-sm text-ink-muted" aria-live="polite">
            {allDone && doneHint ? (
              doneHint
            ) : subtitle && !allDone ? (
              subtitle
            ) : (
              <>
                <span key={completed.length} className="tab-icon-pop inline-block font-semibold text-navy tabular">
                  {completed.length}
                </span>{' '}
                of {steps.length} complete
                {completed.length > 0 && completed.length >= steps.length / 2 && !allDone ? (
                  <span key="milestone" className="ml-1.5 inline-block animate-fade-up text-emerald-700">
                    · {steps.length - completed.length === 1 ? 'one to go!' : 'halfway there!'}
                  </span>
                ) : null}
              </>
            )}
          </p>
        </div>
        <div className="relative flex shrink-0 items-center gap-1">
          {celebrate ? <Confetti /> : null}
          <ProgressRing total={steps.length} done={completed.length} />
          {!allDone && minimisable ? (
            <button
              type="button"
              onClick={() => {
                const next = !minimised;
                setMinimised(next);
                remember('min', next ? '1' : '0');
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full text-ink-muted transition-colors hover:bg-navy-50"
              aria-label={minimised ? 'Show the steps' : 'Minimise the steps'}
              aria-expanded={!minimised}
            >
              {minimised ? <Plus className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
            </button>
          ) : null}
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

      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-500',
          minimised && minimisable && !allDone ? 'grid-rows-[0fr] opacity-0' : 'grid-rows-[1fr] opacity-100',
        )}
        style={{ transitionTimingFunction: 'var(--ease-out-soft)' }}
      >
        <div className="min-h-0 overflow-hidden">
      {allDone ? (
        <p className="goal-celebrate mt-4 flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-3 text-sm font-medium text-emerald-800">
          <PartyPopper className="tab-icon-pop h-4 w-4 shrink-0" aria-hidden />
          Every step is done.
        </p>
      ) : null}

      {pending.length > 0 ? (
        <ul className="mt-4">
          {pending.map((step) => {
            const leavingNow = isLeaving(step);
            const next = step.id === nextId;
            return (
              <li key={step.id} className={cn('goal-row', leavingNow && 'goal-row--leave')}>
                <div
                  className={cn(
                    'flex items-center gap-3 rounded-xl px-3 py-3 transition-colors duration-500',
                    next && 'bg-navy-50',
                  )}
                >
                  {leavingNow ? (
                    <span className="tab-icon-pop flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                      <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                    </span>
                  ) : (
                    <span
                      aria-hidden
                      className={cn(
                        'h-5 w-5 shrink-0 rounded-full border-2 border-dashed border-navy/25',
                        next && 'goal-spin',
                      )}
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p
                      className={cn(
                        'flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium transition-colors duration-300',
                        leavingNow ? 'text-ink-muted line-through decoration-emerald-500/60' : 'text-navy',
                      )}
                    >
                      {step.title}
                      {step.optional ? (
                        <span className="rounded-full bg-navy/10 px-1.5 py-px text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                          Optional
                        </span>
                      ) : null}
                      {step.eta && next && !leavingNow ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-normal text-ink-muted">
                          <Clock3 className="h-3 w-3" aria-hidden />
                          {step.eta}
                        </span>
                      ) : null}
                    </p>
                    {step.hint ? (
                      <div
                        className={cn(
                          'grid transition-[grid-template-rows,opacity] duration-500',
                          next ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
                        )}
                        style={{ transitionTimingFunction: 'var(--ease-out-soft)' }}
                      >
                        <p className="overflow-hidden text-xs leading-relaxed text-ink-muted">
                          <span className="block pt-0.5">{step.hint}</span>
                        </p>
                      </div>
                    ) : null}
                  </div>
                  {step.optional && !leavingNow ? (
                    <button
                      type="button"
                      onClick={() => {
                        const nextList = [...skipped, step.id];
                        setSkipped(nextList);
                        remember('skipped', JSON.stringify(nextList));
                      }}
                      className="h-8 shrink-0 rounded-lg px-2 text-xs font-medium text-ink-muted transition-colors hover:text-navy"
                    >
                      Skip
                    </button>
                  ) : null}
                  {step.action && !leavingNow ? (
                    <StepAction
                      step={step}
                      primary={next}
                      busy={busyId === step.id}
                      onRun={() => void run(step)}
                    />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {completed.length > 0 ? (
        <div className="mt-3 border-t border-navy/[0.06] pt-2">
          <button
            type="button"
            onClick={() => setShowCompleted((value) => !value)}
            aria-expanded={completedOpen}
            className="flex min-h-9 items-center gap-1 text-sm text-ink-muted transition-colors hover:text-navy"
          >
            Completed ({completed.length})
            <ChevronDown
              className={cn('h-4 w-4 transition-transform duration-300', completedOpen && 'rotate-180')}
              aria-hidden
            />
          </button>
          <div
            className={cn(
              'grid transition-[grid-template-rows] duration-500',
              completedOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
            )}
            style={{ transitionTimingFunction: 'var(--ease-out-soft)' }}
          >
            <ul className="space-y-0.5 overflow-hidden">
              {completed.map((step) => {
                const fresh = arrived.includes(step.id);
                return (
                  <li
                    key={step.id}
                    className={cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 transition-colors duration-700',
                      fresh ? 'goal-arrive bg-emerald-50' : 'bg-transparent',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white',
                        fresh && 'tab-icon-pop',
                      )}
                      aria-hidden
                    >
                      <Check className="h-3 w-3" strokeWidth={3} />
                    </span>
                    <p className="text-sm text-ink-muted">{step.title}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : null}
        </div>
      </div>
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
    'inline-flex h-8 shrink-0 items-center rounded-lg px-3 text-xs font-semibold transition-[transform,background-color,color,border-color] duration-300 active:scale-95',
    step.action?.variant === 'quiet'
      ? 'text-ink-muted hover:text-red-600'
      : primary
        ? 'border border-navy bg-navy text-white hover:bg-navy-800'
        : 'border border-navy/15 bg-white text-navy hover:bg-navy-50',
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

/**
 * A ring split into one segment per step. Each finished segment draws itself
 * in green; the whole ring gives a small pulse when the goal is complete.
 */
function ProgressRing({ total, done }: { total: number; done: number }) {
  const size = 40;
  const stroke = 4;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const gap = total > 1 ? 4.5 : 0;
  const segment = circumference / total - gap;
  const complete = done === total;
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={cn('-rotate-90', complete && 'goal-ring-done')}
      role="img"
      aria-label={`${done} of ${total} steps complete`}
    >
      {Array.from({ length: total }).map((_, index) => {
        const offset = -index * (segment + gap);
        const filled = index < done;
        return (
          <g key={index}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${segment} ${circumference - segment}`}
              strokeDashoffset={offset}
              className="stroke-navy/10"
            />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDashoffset={offset}
              className="stroke-emerald-500"
              style={{
                strokeDasharray: `${filled ? segment : 0} ${circumference}`,
                // A rounded end still draws a dot at zero length, so hide empty segments.
                opacity: filled ? 1 : 0,
                transition: 'stroke-dasharray 650ms var(--ease-out-soft), opacity 200ms ease',
                transitionDelay: filled ? `${Math.min(index, 3) * 40}ms` : '0ms',
              }}
            />
          </g>
        );
      })}
    </svg>
  );
}

const CONFETTI_COLORS = ['#e3c36f', '#10b981', '#0a1730', '#38bdf8', '#f59e0b', '#a78bfa'];

/** A small CSS-only burst from the ring when the goal is reached. */
function Confetti() {
  return (
    <span aria-hidden className="pointer-events-none absolute left-5 top-5 z-10">
      {Array.from({ length: 18 }).map((_, index) => {
        const angle = (index / 18) * Math.PI * 2;
        const distance = 34 + (index % 3) * 14;
        return (
          <span
            key={index}
            className="goal-confetti absolute block h-1.5 w-1 rounded-[1px]"
            style={
              {
                background: CONFETTI_COLORS[index % CONFETTI_COLORS.length],
                '--dx': `${Math.cos(angle) * distance}px`,
                '--dy': `${Math.sin(angle) * distance - 10}px`,
                '--spin': `${(index % 2 ? 1 : -1) * (180 + index * 20)}deg`,
                animationDelay: `${(index % 4) * 25}ms`,
              } as React.CSSProperties
            }
          />
        );
      })}
    </span>
  );
}
