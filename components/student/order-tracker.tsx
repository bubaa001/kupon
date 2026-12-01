'use client';

import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { FoodImage } from '@/components/food/food-image';
import { GoalChecklist, type GoalStep } from '@/components/ui/goal-checklist';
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

/** After this long without an answer, say so honestly and offer a way out. */
export const SLOW_ACCEPT_MS = 10 * 60_000;

export function orderStage(status: OrderStatus, hasCode = true, waitedMs = 0): Stage {
  switch (status) {
    case 'AWAITING_ACCEPTANCE':
      if (waitedMs > SLOW_ACCEPT_MS) {
        return {
          step: 1,
          title: 'Still waiting for the cafeteria',
          short: 'No answer yet',
          hint: "They may be busy or closed. You haven't paid, so you can cancel.",
          tone: 'stop',
          action: 'View',
        };
      }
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
        title: 'Order cancelled',
            short: 'Cancelled',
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

/** The dish, cafeteria and price, shown on top of the order checklist. */
function OrderHeader({ order }: { order: OrderView }) {
  const hero = order.items[0];
  const extra = Math.max(0, order.itemCount - 1);
  return (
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
  );
}

/**
 * The live order as an animated checklist, the same pattern as the cafeteria
 * setup card: Sent → Cafeteria accepts → Pay → Collect. Each step ticks and
 * folds into Completed as the order moves, the ring fills, and collecting the
 * meal finishes the goal with confetti.
 */
export function OrderTracker({
  order,
  onCancel,
  className,
}: {
  order: OrderView;
  /** Cancel an unpaid order. Shown on the "Cafeteria accepts" step. */
  onCancel?: () => Promise<void> | void;
  className?: string;
}) {
  useTick();
  const waitedMs = Date.now() - new Date(order.createdAt).getTime();
  const stage = orderStage(order.status, Boolean(order.couponCode), waitedMs);
  const status = order.status;
  const slow = status === 'AWAITING_ACCEPTANCE' && waitedMs > SLOW_ACCEPT_MS;
  const ended = status === 'CANCELLED' || status === 'EXPIRED' || status === 'PAYMENT_FAILED';

  if (ended) {
    const tone = TONE[stage.tone];
    return (
      <section
        aria-live="polite"
        className={cn('animate-fade-up rounded-2xl border border-navy/[0.08] bg-white p-4 shadow-card sm:p-5', className)}
      >
        <OrderHeader order={order} />
        <div className="mt-4 flex items-start gap-2">
          <span className={cn('mt-[7px] h-2 w-2 shrink-0 rounded-full', tone.dot)} />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold leading-snug tracking-[-0.02em] text-navy">{stage.title}</h2>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">{stage.hint}</p>
          </div>
        </div>
      </section>
    );
  }

  const accepted = status !== 'AWAITING_ACCEPTANCE';
  const paid = status === 'PENDING' || status === 'VERIFIED';
  const steps: GoalStep[] = [
    { id: 'sent', title: 'Order sent', done: true },
    {
      id: 'accept',
      title: slow ? 'Cafeteria has not answered' : 'Cafeteria accepts',
      hint: slow ? stage.hint : "Usually a minute or two. You don't pay until they accept.",
      done: accepted,
      action:
        onCancel && !accepted
          ? { label: slow ? 'Cancel order' : 'Cancel', onClick: onCancel, variant: slow ? undefined : 'quiet' }
          : undefined,
    },
    {
      id: 'pay',
      title: `Pay ${formatTZS(order.total)}`,
      hint:
        status === 'PAYMENT_PENDING'
          ? 'Confirming your payment. Approve it on your phone if asked.'
          : 'Tap Pay below. Your coupon appears straight away.',
      done: paid,
      action:
        onCancel && status === 'AWAITING_PAYMENT'
          ? { label: 'Cancel', onClick: onCancel, variant: 'quiet' }
          : undefined,
    },
    {
      id: 'collect',
      title: 'Show your code and collect',
      hint: order.couponCode
        ? 'Show the coupon below at the counter to get your meal.'
        : 'Your coupon is on hold while a problem is checked.',
      done: status === 'VERIFIED',
    },
  ];

  return (
    <GoalChecklist
      className={className}
      header={<OrderHeader order={order} />}
      title={stage.title}
      subtitle={`Sent ${relativeTime(order.createdAt)} · Ref ${order.reference.replace('ORD-', '')}`}
      doneTitle="Collected. Enjoy your meal!"
      doneHint="This coupon has been used."
      minimisable={false}
      steps={steps}
    />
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
  const stage = orderStage(
    order.status,
    Boolean(order.couponCode),
    Date.now() - new Date(order.createdAt).getTime(),
  );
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
