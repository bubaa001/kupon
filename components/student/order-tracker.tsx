'use client';

import { useEffect, useState } from 'react';
import { Check, ChevronRight } from 'lucide-react';
import { FoodImage } from '@/components/food/food-image';
import { cn, formatTZS, relativeTime } from '@/lib/utils';
import type { OrderStatus, OrderView } from '@/lib/orders/types';

/**
 * The four moments of every order, in the student's words.
 * Request → the cafeteria accepts → you pay → you collect.
 */
const STEPS = ['Sent', 'Accepted', 'Paid', 'Collected'] as const;

type Stage = {
  /** Index of the step currently happening (0-3); 4 = all done. */
  step: number;
  title: string;
  hint: string;
  tone: 'wait' | 'act' | 'ready' | 'done' | 'stop';
  /** Short label for the action button in the compact row. */
  action: string;
  /** Few-word status for the compact row. */
  short: string;
};

export function orderStage(status: OrderStatus, hasCode = true): Stage {
  switch (status) {
    case 'AWAITING_ACCEPTANCE':
      return {
        step: 1,
        title: 'The cafeteria is checking your order',
            short: 'Waiting for the cafeteria',
        hint: "Usually a minute or two. You don't pay until they accept, and this page updates by itself.",
        tone: 'wait',
        action: 'View',
      };
    case 'AWAITING_PAYMENT':
      return {
        step: 2,
        title: 'Accepted! Pay to get your coupon',
            short: 'Accepted · pay now',
        hint: 'Your meal is set aside for you. Pay now and your coupon appears straight away.',
        tone: 'act',
        action: 'Pay now',
      };
    case 'PAYMENT_PENDING':
      return {
        step: 2,
        title: 'Confirming your payment…',
            short: 'Confirming payment',
        hint: 'Approve the request on your phone if asked. Your coupon appears once it is confirmed.',
        tone: 'wait',
        action: 'View',
      };
    case 'PENDING':
      return hasCode
        ? {
            step: 3,
            title: 'Paid. Show your code at the counter',
            short: 'Ready · show code',
            hint: 'Open the coupon and show it to the cafeteria staff to collect your meal.',
            tone: 'ready',
            action: 'Show code',
          }
        : {
            step: 3,
            title: 'Paid. The cafeteria is reviewing this order',
            short: 'Paid · under review',
            hint: 'Your coupon is on hold while a problem is checked. You will see the outcome here.',
            tone: 'wait',
            action: 'View',
          };
    case 'VERIFIED':
      return {
        step: 4,
        title: 'Collected. Enjoy your meal!',
            short: 'Collected',
        hint: 'This coupon has been used.',
        tone: 'done',
        action: 'View',
      };
    case 'PAYMENT_FAILED':
      return {
        step: 2,
        title: 'Payment did not go through',
            short: 'Payment failed',
        hint: 'No coupon was issued and no money was taken. You can order again.',
        tone: 'stop',
        action: 'View',
      };
    case 'CANCELLED':
      return {
        step: 1,
        title: 'The cafeteria could not take this order',
            short: 'Not accepted',
        hint: 'No payment was taken. Try another dish or cafeteria.',
        tone: 'stop',
        action: 'View',
      };
    case 'EXPIRED':
    default:
      return {
        step: 1,
        title: 'This order expired',
            short: 'Expired',
        hint: 'No coupon is active for it.',
        tone: 'stop',
        action: 'View',
      };
  }
}

const TONE = {
  wait: { dot: 'bg-sky-500', text: 'text-sky-700', fill: 'bg-sky-500' },
  act: { dot: 'bg-gold', text: 'text-gold-600', fill: 'bg-gold' },
  ready: { dot: 'bg-emerald-500', text: 'text-emerald-700', fill: 'bg-emerald-500' },
  done: { dot: 'bg-emerald-500', text: 'text-emerald-700', fill: 'bg-emerald-500' },
  stop: { dot: 'bg-red-500', text: 'text-red-600', fill: 'bg-red-400' },
} as const;

/** Re-renders every 20s so "sent 2 min ago" stays honest. */
function useTick() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((value) => value + 1), 20_000);
    return () => window.clearInterval(timer);
  }, []);
}

/** Four dots joined by a bar that fills up to the current step. */
function StepBar({ stage }: { stage: Stage }) {
  const tone = TONE[stage.tone];
  const doneUpTo = Math.min(stage.step, STEPS.length); // steps before this are complete
  const fill = stage.tone === 'stop' ? 0 : Math.min(1, (doneUpTo - 0.5) / (STEPS.length - 1));
  return (
    <div>
      <div className="relative mx-2 h-1 rounded-full bg-navy/10">
        <span
          className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-700', tone.fill)}
          style={{ width: `${Math.max(0, fill) * 100}%`, transitionTimingFunction: 'var(--ease-out-soft)' }}
        />
      </div>
      <ol className="-mt-[9px] grid grid-cols-4">
        {STEPS.map((label, index) => {
          const complete = index < doneUpTo && stage.tone !== 'stop';
          const current = index === doneUpTo && stage.tone !== 'done';
          return (
            <li key={label} className="flex flex-col items-center gap-1.5 first:items-start last:items-end">
              <span
                className={cn(
                  'flex h-[14px] w-[14px] items-center justify-center rounded-full ring-4 ring-white transition-colors duration-300',
                  complete ? tone.fill : current ? 'bg-white' : 'bg-navy/15',
                  current && 'border-2 border-current',
                  current && tone.text,
                )}
              >
                {complete ? <Check className="h-2.5 w-2.5 text-white" strokeWidth={3} aria-hidden /> : null}
                {current && stage.tone === 'wait' ? (
                  <span className={cn('h-1.5 w-1.5 animate-pulse rounded-full', tone.dot)} />
                ) : null}
              </span>
              <span
                className={cn(
                  'text-[11px] font-medium',
                  complete || current ? 'text-navy' : 'text-ink-muted',
                )}
              >
                {label}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * The full tracker at the top of an open order: what is happening now, what to
 * do, and how far along the order is.
 */
export function OrderTracker({ order, className }: { order: OrderView; className?: string }) {
  useTick();
  const stage = orderStage(order.status, Boolean(order.couponCode));
  const tone = TONE[stage.tone];
  const hero = order.items[0];
  const extra = Math.max(0, order.itemCount - 1);

  return (
    <section
      aria-live="polite"
      className={cn('animate-fade-up rounded-2xl border border-navy/[0.08] bg-white p-4 shadow-card sm:p-5', className)}
    >
      <div className="flex items-center gap-3">
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-navy-50">
          <FoodImage src={hero?.imageUrl} name={hero?.name ?? 'Meal'} className="absolute inset-0" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-semibold text-navy">
            {hero?.name ?? 'Your order'}
            {extra > 0 ? <span className="ml-1 text-sm font-medium text-ink-muted">+{extra} more</span> : null}
          </p>
          <p className="truncate text-sm text-ink-muted">
            {order.vendor.name} · {formatTZS(order.total)}
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-start gap-2">
        <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', tone.dot, stage.tone === 'wait' && 'animate-pulse')} />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold leading-snug tracking-[-0.02em] text-navy">{stage.title}</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">{stage.hint}</p>
        </div>
      </div>

      <div className="mt-5">
        <StepBar stage={stage} />
      </div>

      <p className="mt-4 text-xs text-ink-muted">
        Sent {relativeTime(order.createdAt)} · Ref {order.reference.replace('ORD-', '')}
      </p>
    </section>
  );
}

/** One readable row per active order, for lists (Order page, Home). */
export function ActiveOrderRow({
  order,
  onOpen,
}: {
  order: OrderView;
  onOpen: (order: OrderView) => void;
}) {
  useTick();
  const stage = orderStage(order.status, Boolean(order.couponCode));
  const tone = TONE[stage.tone];
  const hero = order.items[0];
  const extra = Math.max(0, order.itemCount - 1);
  const primary = stage.tone === 'act' || stage.tone === 'ready';

  return (
    <button
      type="button"
      onClick={() => onOpen(order)}
      className="press w-full rounded-2xl border border-navy/[0.08] bg-white p-3.5 text-left shadow-card"
    >
      <div className="flex items-center gap-3">
        <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-navy-50">
          <FoodImage src={hero?.imageUrl} name={hero?.name ?? 'Meal'} className="absolute inset-0" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold text-navy">
            {hero?.name ?? 'Your order'}
            {extra > 0 ? <span className="ml-1 text-xs font-medium text-ink-muted">+{extra}</span> : null}
          </p>
          <p className={cn('mt-0.5 flex items-center gap-1.5 text-xs font-semibold', tone.text)}>
            <span className={cn('h-1.5 w-1.5 rounded-full', tone.dot, stage.tone === 'wait' && 'animate-pulse')} />
            <span className="truncate">{stage.short}</span>
          </p>
          <p className="mt-0.5 truncate text-xs text-ink-muted">
            {order.vendor.name} · {formatTZS(order.total)} · {relativeTime(order.createdAt)}
          </p>
        </div>
        <span
          className={cn(
            'inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold',
            primary
              ? stage.tone === 'act'
                ? 'bg-gold text-navy'
                : 'bg-emerald-600 text-white'
              : 'text-ink-muted',
          )}
        >
          {stage.action}
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        </span>
      </div>
      <div className="mt-3 grid grid-cols-4 gap-1" aria-hidden>
        {STEPS.map((label, index) => (
          <span
            key={label}
            className={cn(
              'h-1 rounded-full transition-colors duration-500',
              stage.tone !== 'stop' && index < stage.step ? tone.fill : 'bg-navy/10',
            )}
          />
        ))}
      </div>
    </button>
  );
}
