'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  CalendarDays,
  ChefHat,
  ChevronRight,
  Receipt,
  ScanLine,
  UtensilsCrossed,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { SectionHeading } from '@/components/ui/section-heading';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton, TransactionSkeleton } from '@/components/ui/skeleton';
import { ActiveOrderRow } from '@/components/student/order-tracker';
import { ApiClientError, apiFetch } from '@/lib/client-api';
import { useAutoRefresh } from '@/lib/use-auto-refresh';
import { cn, formatTZS } from '@/lib/utils';
import { useT } from '@/lib/i18n';
import dynamic from 'next/dynamic';
// Loaded only when a buyer opens an order, to keep the first screen light.
const OrderSheet = dynamic(
  () => import('@/components/student/order-sheet').then((mod) => mod.OrderSheet),
  { ssr: false },
);
import { PushPrompt } from '@/components/student/push-prompt';
import { ErrorState } from './_components/error-state';
import { TransactionRow } from './_components/transaction-row';
import type { StudentDashboardData } from './_lib/types';
import { toast } from 'sonner';
import { GoalChecklist, type GoalStep } from '@/components/ui/goal-checklist';
import { enablePush, pushSupported } from '@/lib/push-client';

function greetingKey() {
  const hour = new Date().getHours();
  if (hour < 12) return 'home.greetMorning' as const;
  if (hour < 17) return 'home.greetAfternoon' as const;
  return 'home.greetEvening' as const;
}

/** Same on the loading view and the loaded page, so it never swaps text. */
function HomeHero() {
  const { t } = useT();
  return (
    <section
      className="relative isolate overflow-hidden rounded-2xl bg-navy p-5 text-white sm:p-7"
      aria-label="Start a meal order"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold to-transparent"
      />
      <p className="text-2xl font-medium leading-tight tracking-[-0.045em] sm:text-3xl">
        {t('home.heroTitle')}
      </p>
      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <Button
          asChild
          variant="gold"
          size="lg"
          className="w-full rounded-full px-5 text-sm sm:w-auto sm:text-base"
        >
          <Link href="/student/pay">
            <ScanLine aria-hidden />
            {t('home.scan')}
            <ChevronRight className="h-4 w-4" aria-hidden />
          </Link>
        </Button>
      </div>
    </section>
  );
}

/** "Good morning, Anna". While loading, a soft bar stands in for the name only. */
function Greeting({ name, loading = false }: { name?: string; loading?: boolean }) {
  const { t } = useT();
  return (
    <h1 className="flex flex-wrap items-center gap-x-2 text-[1.65rem] font-medium leading-tight tracking-[-0.045em] text-navy sm:text-[2rem]">
      <span>
        {t(greetingKey())}
        {loading || name ? ',' : ''}
      </span>
      {loading ? (
        <span aria-hidden className="skeleton-shimmer inline-block h-7 w-28 rounded-lg" />
      ) : name ? (
        <span className="animate-fade-up">{name}</span>
      ) : null}
    </h1>
  );
}

function HomeSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <Greeting loading />
      <HomeHero />
      <Card className="p-4 sm:p-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="flex items-start gap-2.5">
              <Skeleton className="h-8 w-8 rounded-lg" />
              <div className="space-y-1.5">
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="h-5 w-20" />
              </div>
            </div>
          ))}
        </div>
      </Card>
      <Card className="p-5">
        <Skeleton className="h-4 w-40" />
        <div className="mt-4">
          <TransactionSkeleton />
        </div>
      </Card>
    </div>
  );
}

/**
 * A new student's first goal: one meal through Kupon, step by step. Each step
 * ticks itself as the order moves; alerts can be switched on right here.
 */
function FirstMealChecklist({ data }: { data: StudentDashboardData }) {
  const [alerts, setAlerts] = useState<'on' | 'off' | 'unsupported'>('off');

  useEffect(() => {
    if (!pushSupported()) setAlerts('unsupported');
    else if (Notification.permission === 'granted') setAlerts('on');
  }, []);

  const ordered = data.pendingOrders.length > 0 || data.recentTransactions.length > 0;
  const paid =
    data.pendingOrders.some((order) => order.status === 'PENDING') ||
    data.recentTransactions.some((tx) => tx.status === 'SETTLED');
  const collected = data.stats.couponsUsed > 0;

  const steps: GoalStep[] = [
    { id: 'account', title: 'Create your account', done: true },
    ...(alerts === 'unsupported'
      ? []
      : [
          {
            id: 'alerts',
            title: 'Turn on order alerts',
            hint: 'Get a buzz the moment the cafeteria accepts your order.',
            done: alerts === 'on',
            optional: true,
            eta: '5 sec',
            action: {
              label: 'Turn on',
              onClick: async () => {
                const result = await enablePush().catch(() => 'denied' as const);
                if (result === 'granted') {
                  setAlerts('on');
                  toast.success('Alerts are on.');
                } else {
                  toast.error('Alerts are blocked. Allow notifications for Kupon in your browser settings.');
                }
              },
            },
          } satisfies GoalStep,
        ]),
    {
      id: 'order',
      title: 'Order your first meal',
      hint: 'Scan the counter QR or pick a cafeteria. You pay only after they accept.',
      done: ordered,
      eta: '1 min',
      action: { label: 'Order', href: '/student/pay' },
    },
    {
      id: 'pay',
      title: 'Pay and get your coupon',
      hint: 'Once the cafeteria accepts, pay on your phone. The coupon appears straight away.',
      done: paid,
      action: { label: 'Open', href: '/student/pay' },
    },
    {
      id: 'collect',
      title: 'Show your code and eat',
      hint: 'Show the coupon at the counter and collect your food.',
      done: collected,
      action: { label: 'Coupon', href: '/student/pay' },
    },
  ];

  return (
    <GoalChecklist
      title="Your first Kupon meal"
      doneTitle="First meal done!"
      doneHint="You know the whole flow now. Enjoy."
      dismissKey="kupon-student-first-meal"
      steps={steps}
    />
  );
}

export default function StudentHomePage() {
  const [data, setData] = useState<StudentDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const { t } = useT();
  const router = useRouter();

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      setData(await apiFetch<StudentDashboardData>('/api/student/dashboard'));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'We could not load your details.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);
  useAutoRefresh(() => {
    void load(true);
  });

  if (loading && !data) return <HomeSkeleton />;

  if (!data) {
    return (
      <div className="space-y-5">
        <Greeting />
        <HomeHero />
        <ErrorState
          message={error ?? 'We could not load your details.'}
          onRetry={() => void load()}
        />
      </div>
    );
  }

  const firstName = data.student.name.trim().split(/\s+/)[0] || 'there';
  // Nothing ordered yet: show how it works instead of a dashboard full of zeros.
  const isNewStudent = data.stats.couponsUsed === 0;

  const stats = [
    {
      label: t('stats.today'),
      value: formatTZS(data.stats.todaySpent),
      icon: UtensilsCrossed,
    },
    {
      label: t('stats.week'),
      value: formatTZS(data.stats.weekSpent),
      icon: CalendarDays,
    },
    {
      label: t('stats.meals'),
      value: String(data.stats.mealsThisWeek),
      icon: ChefHat,
    },
    {
      label: t('stats.coupons'),
      value: String(data.stats.couponsUsed),
      icon: Receipt,
    },
  ];

  return (
    <div className="space-y-5">
      <Greeting name={firstName} />

      {data.pendingOrders.length > 0 ? (
        <section aria-labelledby="home-orders" className="space-y-2">
          <h2 id="home-orders" className="eyebrow">
            Your orders
          </h2>
          <div className="stagger-in space-y-2">
            {data.pendingOrders.map((entry) => (
              <ActiveOrderRow key={entry.id} order={entry} onOpen={() => router.push('/student/pay')} />
            ))}
          </div>
        </section>
      ) : null}

      <HomeHero />

      {/* New students turn alerts on from their checklist instead. */}
      {isNewStudent ? null : <PushPrompt />}

      {/* Stays through the first collected meal so its finish can be celebrated, then hides. */}
      {data.stats.couponsUsed <= 1 ? <FirstMealChecklist data={data} /> : null}

      {isNewStudent ? null : (
        <>
      <Card className="animate-fade-up p-4 [animation-delay:60ms] motion-reduce:animate-none sm:p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">
          {stats.map((item, index) => {
            const Icon = item.icon;
            return (
              <div key={item.label} className="flex items-start gap-2.5">
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg',
                    index === 3 ? 'bg-gold-50 text-gold-600' : 'bg-navy-50 text-navy',
                  )}
                  aria-hidden
                >
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                    {item.label}
                  </dt>
                  <dd className="mt-0.5 truncate text-base font-medium tracking-[-0.02em] tabular text-navy">
                    {item.value}
                  </dd>
                </div>
              </div>
            );
          })}
        </dl>
      </Card>

      <Card className="animate-fade-up p-5 [animation-delay:120ms] motion-reduce:animate-none">
        <SectionHeading
          title={t('home.recent')}
          actionLabel={t('home.allHistory')}
          actionHref="/student/history"
        />
        <div className="mt-2">
          {data.recentTransactions.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title={t('home.empty')}
              description={t('home.emptyLead')}
              compact
              action={
                <Button asChild size="sm">
                  <Link href="/student/pay">{t('home.orderMeal')}</Link>
                </Button>
              }
            />
          ) : (
            <div className="space-y-0.5">
              {data.recentTransactions.map((tx) => (
                <TransactionRow key={tx.id} tx={tx} onOpen={setOpenOrderId} />
              ))}
            </div>
          )}
        </div>
      </Card>
        </>
      )}
      <OrderSheet orderId={openOrderId} onClose={() => setOpenOrderId(null)} />
    </div>
  );
}
