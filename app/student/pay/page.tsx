'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ChevronRight,
  Loader2,
  MapPin,
  ScanLine,
  Search,
  Smartphone,
  Store,
  UtensilsCrossed,
} from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/ui/page-header';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FoodProductCard } from '@/components/food';
import { FoodThumb } from '@/components/orders/food-thumb';
import dynamic from 'next/dynamic';
// The coupon (with its QR library) loads only once there is a coupon to show.
const FoodCoupon = dynamic(
  () => import('@/components/orders/food-coupon').then((mod) => mod.FoodCoupon),
  { ssr: false },
);
import { ActiveOrderRow, OrderTracker } from '@/components/student/order-tracker';
import {
  CafeteriaNoticeAlert,
  cafeteriaNoticeSummary,
  cafeteriaNoticeTitle,
} from '@/components/student/cafeteria-notice';
import { QrScanner } from '@/components/qr/qr-scanner';
import { ApiClientError, apiFetch, postJson } from '@/lib/client-api';
import { cn, formatTZS } from '@/lib/utils';
import { useAutoRefresh } from '@/lib/use-auto-refresh';
import { useT } from '@/lib/i18n';
import type {
  OrderView,
  PlaceOrderInput,
  StudentOrdersData,
  VendorMenuData,
} from '@/lib/orders/types';
import { testPaymentSecondsRemaining } from '@/lib/orders/payment-ttl';
import { parseVendorQr } from '@/lib/orders/qr-payload';
import type { StudentCheckoutData, StudentDashboardData } from '../_lib/types';
import { ErrorState } from '../_components/error-state';

type Phase = 'boot' | 'scan' | 'menu' | 'payment' | 'payment-failed' | 'coupon';

type PlaceOrderResponse = {
  order: OrderView;
  transactionId: string | null;
  payment: {
    status: 'AWAITING_ACCEPTANCE' | 'AWAITING_PAYMENT' | 'PENDING' | 'SETTLED';
    message: string;
    demo: boolean;
    amountCharged: number;
    apiFee: number;
    kuponFee: number;
    requiresAcceptance: boolean;
  };
};

type MenuItem = VendorMenuData['items'][number];

const PAYMENT_STAGES = [
  { id: 'INITIATED', label: 'Request created' },
  { id: 'RECEIVED', label: 'Payment received' },
  { id: 'CONFIRMED', label: 'Payment confirmed' },
] as const;

function vibrate(pattern: number | number[]) {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    navigator.vibrate(pattern);
  }
}

function PaySkeleton() {
  return (
    <div className="space-y-5">
      <div className="space-y-2">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-[280px] w-full rounded-xl" />
      <Skeleton className="h-[180px] w-full rounded-xl" />
    </div>
  );
}

function PayingPanel() {
  return (
    <div className="flex flex-col items-center py-8 text-center">
      <span className="relative flex h-20 w-20 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-primary-200/60" aria-hidden />
        <span className="relative flex h-16 w-16 animate-soft-float items-center justify-center rounded-2xl bg-primary-50 text-primary-600">
          <UtensilsCrossed className="h-7 w-7" aria-hidden />
        </span>
      </span>
      <p className="mt-4 text-base font-semibold text-slate-900">Sending your meal request…</p>
      <p className="mt-1 max-w-[16rem] text-xs leading-relaxed text-slate-500">
        No payment is taken until the cafeteria accepts your request.
      </p>
      <p className="mt-4 flex items-center gap-2 text-[11px] text-slate-400">
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
        Working…
      </p>
    </div>
  );
}

export default function PayPage() {
  const [phase, setPhase] = useState<Phase>('boot');
  const [bootError, setBootError] = useState<string | null>(null);
  const [student, setStudent] = useState<StudentDashboardData['student'] | null>(null);
  const [paymentMessage, setPaymentMessage] = useState('');
  const [useCredit, setUseCredit] = useState(false);
  const [campusVendors, setCampusVendors] = useState<StudentCheckoutData['vendors']>([]);
  const [vendorLoadError, setVendorLoadError] = useState(false);

  const [scanActive, setScanActive] = useState(false);
  const [scanningBusy, setScanningBusy] = useState(false);
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [codeInput, setCodeInput] = useState('');

  const [menu, setMenu] = useState<VendorMenuData | null>(null);
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');
  const [cart, setCart] = useState<Record<string, number>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const [note, setNote] = useState('');
  // The note is optional, so it stays collapsed and never opens the keyboard by itself.
  const [noteOpen, setNoteOpen] = useState(false);
  const { t } = useT();
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [order, setOrder] = useState<OrderView | null>(null);
  // Cafeteria notices already shown as a toast, so polling does not repeat them.
  const announcedNotices = useRef(new Set<string>());

  // Paid coupons waiting for the vendor live on the scan screen as a card deck.
  const [pendingOrders, setPendingOrders] = useState<OrderView[]>([]);
  const [pendingPaymentOrders, setPendingPaymentOrders] = useState<OrderView[]>([]);
  const [clockNow, setClockNow] = useState(Date.now());
  const [pendingLoading, setPendingLoading] = useState(true);
  const [pendingError, setPendingError] = useState<string | null>(null);

  // Last seen status per order, so a change (accepted, declined) can buzz once.
  const knownStatuses = useRef(new Map<string, string>());

  const loadBoot = useCallback(async () => {
    setPhase('boot');
    setBootError(null);
    setPendingLoading(true);
    try {
      const data = await apiFetch<StudentCheckoutData>('/api/student/checkout');
      setStudent(data.student);
      setCampusVendors(data.vendors);
      setVendorLoadError(data.vendorLoadError);
      const pending = data.orders.filter((entry) =>
        ['PENDING', 'AWAITING_ACCEPTANCE', 'AWAITING_PAYMENT'].includes(entry.status),
      );
      const paymentWaiting = data.orders.filter((entry) => entry.status === 'PAYMENT_PENDING');
      for (const entry of data.orders) knownStatuses.current.set(entry.id, entry.status);
      setPendingOrders(pending);
      setPendingPaymentOrders(paymentWaiting);
      setPendingError(null);
      setPendingLoading(false);

      // A pending test payment never blocks scanning or placing another order.
      if (pending.length === 1 && paymentWaiting.length === 0) {
        setOrder(pending[0]);
        setUseCredit(pending[0].useCafeteriaCredit);
        setPhase('coupon');
      } else {
        setPhase('scan');
      }
    } catch (error) {
      setPendingError(
        error instanceof ApiClientError
          ? error.message
          : 'We could not load your coupons. Check your connection and try again.',
      );
      setBootError(
        error instanceof ApiClientError
          ? error.message
          : 'We could not load your details. Check your connection and try again.',
      );
      setPendingLoading(false);
      setPhase('scan');
    }
  }, []);

  useEffect(() => {
    void loadBoot();
  }, [loadBoot]);

  const refreshPending = useCallback(async (silent = false) => {
    if (!silent) setPendingLoading(true);
    try {
      const data = await apiFetch<StudentOrdersData>('/api/student/orders?status=ALL');
      for (const entry of data.orders) {
        const before = knownStatuses.current.get(entry.id);
        if (before && before !== entry.status) {
          const dish = entry.items[0]?.name ?? 'Your order';
          if (entry.status === 'AWAITING_PAYMENT') {
            vibrate([30, 40, 60]);
            toast.success(`${dish} was accepted`, { description: 'Pay now to get your coupon.' });
          } else if (entry.status === 'CANCELLED') {
            vibrate([30, 40, 30]);
            toast.warning(`${dish} could not be served`, { description: 'No payment was taken.' });
          } else if (entry.status === 'VERIFIED') {
            vibrate([40, 40, 90]);
            toast.success('Coupon verified. Collect your meal.');
          }
        }
        knownStatuses.current.set(entry.id, entry.status);
      }
      setPendingOrders(
        data.orders.filter((entry) =>
          ['PENDING', 'AWAITING_ACCEPTANCE', 'AWAITING_PAYMENT'].includes(entry.status),
        ),
      );
      setPendingPaymentOrders(data.orders.filter((entry) => entry.status === 'PAYMENT_PENDING'));
      setPendingError(null);
    } catch (err) {
      setPendingError(
        err instanceof ApiClientError
          ? err.message
          : 'We could not load your coupons. Try again.',
      );
    } finally {
      if (!silent) setPendingLoading(false);
    }
  }, []);

  useEffect(() => {
    if (phase !== 'payment' && pendingPaymentOrders.length === 0) return;
    const timer = window.setInterval(() => setClockNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [phase, pendingPaymentOrders.length]);

  useAutoRefresh(
    () => {
      void refreshPending(true);
    },
    3000,
    phase === 'scan' && (pendingPaymentOrders.length > 0 || pendingOrders.length > 0),
  );

  // Withdraw an unpaid order (nothing to refund), then go back to choosing.
  async function cancelOrder(target: OrderView) {
    if (!window.confirm('Cancel this order? You have not paid anything.')) return;
    try {
      await postJson(`/api/student/orders/${encodeURIComponent(target.id)}/cancel`, {});
      setPendingOrders((previous) => previous.filter((entry) => entry.id !== target.id));
      toast.success('Order cancelled. Nothing was charged.');
      resetToScan();
      void refreshPending(true);
    } catch (error) {
      toast.error(error instanceof ApiClientError ? error.message : 'Could not cancel. Try again.');
    }
  }

  const openCoupon = useCallback((next: OrderView) => {
    setOrder(next);
    setUseCredit(next.useCafeteriaCredit);
    setPhase('coupon');
  }, []);

  const scanVendor = useCallback(
    async (payload: { token?: string; code?: string }) => {
      if (scanningBusy) return;
      setScanningBusy(true);
      setScanError(null);
      if (payload.code) setBusyCode(payload.code);
      try {
        const data = await postJson<VendorMenuData>('/api/student/vendor-scan', payload);
        setMenu(data);
        setCart({});
        setUseCredit(false);
        setCategory('All');
    setQuery('');
        setQuery('');
        setNote('');
        setFormError(null);
        setReviewOpen(false);
        setScanActive(false);
        setCodeInput('');
        setPhase('menu');
        vibrate(30);
        toast.success(`${data.vendor.name} menu loaded`, {
          description: `${data.items.length} ${data.items.length === 1 ? 'dish' : 'dishes'} available. Pick your meal.`,
        });
      } catch (err) {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'We could not load this cafeteria menu. Try again.';
        setScanError(message);
        setScanActive(false);
        toast.error(message);
      } finally {
        setScanningBusy(false);
        setBusyCode(null);
      }
    },
    [scanningBusy],
  );

  const handleQrResult = useCallback(
    (value: string) => {
      const vendorCode = parseVendorQr(value);
      // New compact QR contains the public vendor code. Old printed QRs still
      // carry a signed JWT, so keep the token fallback for compatibility.
      void scanVendor(vendorCode ? { code: vendorCode } : { token: value });
    },
    [scanVendor],
  );

  const resetToScan = useCallback(() => {
    setOrder(null);
    setMenu(null);
    setCart({});
    setCategory('All');
    setNote('');
    setReviewOpen(false);
    setFormError(null);
    setPaymentMessage('');
    setScanError(null);
    setScanActive(false);
    setCodeInput('');
    setPhase('scan');
    void refreshPending();
  }, [refreshPending]);

  function submitCode(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = codeInput.trim().toUpperCase();
    if (code.length < 3) {
      setScanError('Enter a cafeteria code, for example V-CAMPUS-001.');
      return;
    }
    void scanVendor({ code });
  }

  const categories = useMemo(() => {
    if (!menu) return [];
    return ['All', ...Array.from(new Set(menu.items.map((item) => item.category)))];
  }, [menu]);

  const visibleItems = useMemo(() => {
    if (!menu) return [];
    const needle = query.trim().toLowerCase();
    return menu.items.filter(
      (item) =>
        (category === 'All' || item.category === category) &&
        (!needle || item.name.toLowerCase().includes(needle)),
    );
  }, [menu, category, query]);

  const cartEntries = useMemo(() => {
    if (!menu) return [] as { item: MenuItem; quantity: number }[];
    return Object.entries(cart)
      .map(([id, quantity]) => {
        const item = menu.items.find((entry) => entry.id === id);
        return item ? { item, quantity } : null;
      })
      .filter((entry): entry is { item: MenuItem; quantity: number } => entry !== null);
  }, [cart, menu]);

  const itemCount = cartEntries.reduce((sum, entry) => sum + entry.quantity, 0);
  const subtotal = cartEntries.reduce((sum, entry) => sum + entry.item.price * entry.quantity, 0);
  const cafeteriaCreditUsed = useCredit
    ? Math.min(subtotal, menu?.student.cafeteriaCreditBalance ?? 0)
    : 0;
  const amountDue = subtotal - cafeteriaCreditUsed;
  const apiFeeEstimate = Math.round((amountDue * 2.5) / 100);
  const totalChargedEstimate = amountDue + apiFeeEstimate;
  const canPay = itemCount > 0 && !submitting;
  function changeQuantity(menuItemId: string, quantity: number) {
    setCart((previous) => {
      const next = { ...previous };
      if (quantity <= 0) delete next[menuItemId];
      else next[menuItemId] = Math.min(10, quantity);
      return next;
    });
    setFormError(null);
    vibrate(12);
  }

  async function submitOrder() {
    if (!menu || !canPay) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const payload: PlaceOrderInput = {
        vendorId: menu.vendor.id,
        useCredit,
        items: cartEntries.map(({ item, quantity }) => ({
          menuItemId: item.id,
          quantity,
        })),
      };
      if (note.trim()) payload.note = note.trim();

      const result = await postJson<PlaceOrderResponse>('/api/student/orders', payload);
      setOrder(result.order);
      setPaymentMessage(result.payment.message);
      setPendingOrders((previous) => [
        result.order,
        ...previous.filter((entry) => entry.id !== result.order.id),
      ]);
      setReviewOpen(false);
      setCart({});
      setNote('');
      setPhase('coupon');
      toast.success(
        result.order.status === 'AWAITING_ACCEPTANCE'
          ? 'Request sent. Wait for the cafeteria to confirm the food is available.'
          : 'The cafeteria accepted your request. Pay now to get your coupon.',
        { description: `${menu.vendor.name} • ${formatTZS(result.order.total)}` },
      );
    } catch (err) {
      const message =
        err instanceof ApiClientError ? err.message : 'Payment did not go through. Try again.';
      setFormError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  async function payApprovedOrder(nextOrder: OrderView) {
    setSubmitting(true);
    try {
      const result = await postJson<PlaceOrderResponse>(
        `/api/student/orders/${encodeURIComponent(nextOrder.id)}/pay`,
        { useCredit },
      );
      setOrder(result.order);
      setPaymentMessage(result.payment.message);
      if (result.payment.status === 'PENDING') {
        setPendingPaymentOrders((previous) => [
          result.order,
          ...previous.filter((entry) => entry.id !== result.order.id),
        ]);
        setPhase('payment');
        toast.info('Payment in progress. Your coupon is issued once it is confirmed.');
      } else {
        setPendingOrders((previous) => [
          result.order,
          ...previous.filter((entry) => entry.id !== result.order.id),
        ]);
        setPhase('coupon');
        toast.success('Payment complete. Your coupon is ready.');
      }
    } catch (error) {
      const message = error instanceof ApiClientError ? error.message : 'Could not start payment.';
      setFormError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  }

  // Follow approval, payment, and coupon verification transitions.
  const orderId = order?.id ?? null;
  const orderStatus = order?.status ?? null;

  useEffect(() => {
    const waitingForPayment = phase === 'payment' && orderStatus === 'PAYMENT_PENDING';
    const waitingForVendor =
      phase === 'coupon' &&
      (orderStatus === 'PENDING' ||
        orderStatus === 'AWAITING_ACCEPTANCE' ||
        orderStatus === 'AWAITING_PAYMENT');
    if (!orderId || (!waitingForPayment && !waitingForVendor)) return;

    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      if (cancelled) return;
      try {
        const data = await apiFetch<StudentOrdersData>(
          `/api/student/orders?id=${encodeURIComponent(orderId)}`,
        );
        if (cancelled) return;
        const next = data.orders[0];
        if (next) {
          setOrder(next);
          const notice = next.cafeteriaNotice;
          const noticeKey = notice ? `${next.id}:${notice.kind}:${notice.caseStatus ?? ''}` : null;
          if (notice && noticeKey && !announcedNotices.current.has(noticeKey)) {
            announcedNotices.current.add(noticeKey);
            vibrate([30, 40, 30]);
            toast.warning(cafeteriaNoticeTitle(notice), {
              description: `${notice.reason} ${cafeteriaNoticeSummary(notice)}`,
              duration: 10_000,
            });
          }
          if (next.status === 'PAYMENT_FAILED') {
            setPendingPaymentOrders((previous) => previous.filter((entry) => entry.id !== next.id));
            if (testPaymentSecondsRemaining(next.createdAt) === 0) {
              setOrder(null);
              setPhase('scan');
              toast.info('Payment request expired. You can place another order.');
              return;
            }
            setPhase('payment-failed');
            toast.error('Payment not confirmed.', {
              description:
                'No coupon was issued. This was a test payment; no real money was collected.',
            });
            return;
          }
          if (
            (next.status === 'PENDING' ||
              next.status === 'AWAITING_ACCEPTANCE' ||
              next.status === 'AWAITING_PAYMENT') &&
            waitingForPayment
          ) {
            setPendingPaymentOrders((previous) => previous.filter((entry) => entry.id !== next.id));
            setPendingOrders((previous) => [
              next,
              ...previous.filter((entry) => entry.id !== next.id),
            ]);
            setPhase('coupon');
            vibrate([30, 40, 60]);
            toast.success(
              'Payment confirmed. Your coupon is ready.',
            );
            return;
          }
          if (next.status === 'AWAITING_PAYMENT' && orderStatus === 'AWAITING_ACCEPTANCE') {
            setPendingOrders((previous) => [
              next,
              ...previous.filter((entry) => entry.id !== next.id),
            ]);
            toast.success('The cafeteria accepted your order. Pay now to get your coupon.');
          }
          if (next.status === 'PENDING' && orderStatus !== 'PENDING') {
            setPendingOrders((previous) => [
              next,
              ...previous.filter((entry) => entry.id !== next.id),
            ]);
            toast.success('Your coupon is ready.');
            return;
          }
          if (next.status === 'VERIFIED') {
            setPendingOrders((previous) => previous.filter((entry) => entry.id !== next.id));
            vibrate([40, 40, 90]);
            toast.success('Coupon verified', {
              description: 'The cafeteria verified your coupon. Collect your meal now.',
            });
            return;
          }
          if (next.status === 'CANCELLED') {
            setPendingOrders((previous) => previous.filter((entry) => entry.id !== next.id));
            if (!notice) toast.info('This order was cancelled.');
            return;
          }
        }
      } catch {
        // Transient network errors: keep polling while the coupon is on screen.
      }
      timer = setTimeout(poll, 1000);
    };

    timer = setTimeout(poll, 1000);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [phase, orderId, orderStatus]);

  if (phase === 'boot') return <PaySkeleton />;

  const demoVendors = campusVendors;

  return (
    <div className="space-y-5">
      {phase === 'scan' ? (
        <div key="scan" className="page-enter space-y-5">
          <h1 className="text-[1.65rem] font-medium leading-tight tracking-[-0.045em] text-navy sm:text-[2rem]">
            Order food
          </h1>

          {/* 0. Orders already on the way: the most important thing on screen. */}
          {pendingOrders.length > 0 ? (
            <section aria-labelledby="active-orders" className="space-y-2">
              <h2 id="active-orders" className="eyebrow">
                Your orders
              </h2>
              <div className="stagger-in space-y-2">
                {pendingOrders.map((entry) => (
                  <ActiveOrderRow key={entry.id} order={entry} onOpen={openCoupon} />
                ))}
              </div>
            </section>
          ) : null}
          {pendingError ? (
            <Alert variant="danger" title="Your orders did not load">
              {pendingError}{' '}
              <button type="button" className="font-semibold underline" onClick={() => void refreshPending()}>
                Try again
              </button>
            </Alert>
          ) : null}

          {/* 1. Scan: the fastest way in. */}
          <section
            aria-label="Scan cafeteria QR"
            className="relative isolate overflow-hidden rounded-2xl bg-navy p-4 text-white sm:p-5"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold to-transparent"
            />
            {scanningBusy ? (
              <div className="flex animate-scale-in flex-col items-center justify-center py-10 text-center">
                <Loader2 className="h-7 w-7 animate-spin text-gold" aria-hidden />
                <p className="mt-3 text-sm font-semibold">Opening the menu…</p>
              </div>
            ) : scanActive ? (
              <div className="animate-scale-in space-y-3">
                <QrScanner onResult={handleQrResult} active />
                <Button
                  variant="outline"
                  className="w-full border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
                  onClick={() => setScanActive(false)}
                >
                  Stop camera
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setScanActive(true);
                  setScanError(null);
                }}
                className="group flex w-full items-center gap-4 rounded-xl text-left"
              >
                <span className="flex h-14 w-14 shrink-0 animate-soft-float items-center justify-center rounded-2xl bg-gold text-navy shadow-[inset_0_1px_0_rgb(255_255_255/0.5)] transition-transform duration-200 group-active:scale-90">
                  <ScanLine className="h-7 w-7" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-medium tracking-[-0.03em]">Scan counter QR</span>
                  <span className="block text-xs text-navy-300">Opens the camera</span>
                </span>
                <ChevronRight
                  className="h-5 w-5 text-gold transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden
                />
              </button>
            )}
          </section>

          {scanError ? (
            <Alert variant="danger" title="Scan did not work" className="animate-fade-up">
              {scanError}
            </Alert>
          ) : null}

          {/* 2. Or tap a cafeteria on campus. */}
          <section aria-labelledby="campus-cafeterias" className="space-y-2">
            <h2 id="campus-cafeterias" className="eyebrow">
              Cafeterias at {student?.university.code ?? 'your campus'}
            </h2>
            {vendorLoadError ? (
              <p className="text-xs text-ink-muted" role="status">
                Could not load the list. Scan the QR or enter the code.
              </p>
            ) : null}
            {!vendorLoadError && campusVendors.length === 0 ? (
              <p className="text-xs text-ink-muted">None open right now. Scan the QR or enter the code.</p>
            ) : null}
            <div className="stagger-in space-y-2">
              {demoVendors.map((vendor) => (
                <button
                  key={vendor.code}
                  type="button"
                  onClick={() => void scanVendor({ code: vendor.code })}
                  disabled={scanningBusy}
                  className="press flex min-h-14 w-full items-center gap-3 rounded-2xl border border-navy/[0.08] bg-white px-3.5 py-3 text-left shadow-card transition-colors hover:border-navy/20 disabled:opacity-60"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-50 text-gold-600">
                    <Store className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-navy">{vendor.name}</span>
                    <span className="block truncate text-xs text-ink-muted">
                      {vendor.description || 'Campus cafeteria'}
                    </span>
                  </span>
                  {scanningBusy && busyCode === vendor.code ? (
                    <Loader2 className="h-4 w-4 animate-spin text-primary-600" aria-hidden />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-navy/30" aria-hidden />
                  )}
                </button>
              ))}
            </div>
          </section>

          {pendingPaymentOrders.map((pendingPayment) => {
            const seconds = testPaymentSecondsRemaining(pendingPayment.createdAt, clockNow);
            return (
              <Alert key={pendingPayment.id} variant="warning" title="Payment processing">
                {pendingPayment.vendor.name} · {formatTZS(pendingPayment.total)} ·{' '}
                {seconds > 0 ? `${seconds}s left` : 'expiring'}
              </Alert>
            );
          })}

          {bootError ? <ErrorState message={bootError} onRetry={() => void loadBoot()} /> : null}

          {/* 4. Typing the code is the fallback, so it comes last and stays small. */}
          <form onSubmit={submitCode} className="flex gap-2">
            <Input
              value={codeInput}
              onChange={(event) => setCodeInput(event.target.value.toUpperCase().slice(0, 30))}
              placeholder="Cafeteria code"
              className="font-mono uppercase"
              aria-label="Cafeteria code"
              autoComplete="off"
              spellCheck={false}
            />
            <Button type="submit" variant="outline" loading={scanningBusy} disabled={scanningBusy}>
              Open
            </Button>
          </form>
        </div>
      ) : null}

      {phase === 'menu' && menu ? (
        <div key="menu" className="page-enter space-y-5">
          <section
            className="relative overflow-hidden rounded-2xl bg-navy p-4 text-white sm:p-5"
            aria-label="Cafeteria"
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-gold to-transparent"
            />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-gold">
                  {menu.vendor.code}
                </p>
                <h1 className="mt-1 truncate text-xl font-medium tracking-[-0.03em] sm:text-2xl">
                  {menu.vendor.name}
                </h1>
                <p className="mt-1 flex items-center gap-1.5 truncate text-xs text-navy-300">
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {menu.vendor.universityName} · {menu.items.length}{' '}
                  {t('menu.dishesToday')}
                </p>
                {menu.vendor.hours.label ? (
                  <p className={cn('mt-1.5 inline-flex items-center gap-1.5 text-xs font-semibold', menu.vendor.hours.openNow ? 'text-emerald-300' : 'text-amber-300')}>
                    <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', menu.vendor.hours.openNow ? 'bg-emerald-300' : 'bg-amber-300')} />
                    {menu.vendor.hours.openNow
                      ? `Open · closes ${menu.vendor.hours.closesAt}`
                      : `Closed · opens ${menu.vendor.hours.opensAt}`}
                  </p>
                ) : null}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={resetToScan}
                disabled={submitting}
                className="shrink-0 border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
              >
                <ScanLine aria-hidden />
                {t('menu.change')}
              </Button>
            </div>
          </section>

          {menu.items.length > 6 ? (
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search dishes"
                aria-label="Search dishes"
                className="h-11 rounded-full pl-10"
              />
            </div>
          ) : null}

          {categories.length > 1 ? (
            <div
              className="hide-scrollbar sticky top-14 z-10 -mx-4 flex gap-2 overflow-x-auto bg-canvas px-4 py-2 lg:top-16"
              role="group"
              aria-label="Menu categories"
            >
              {categories.map((item) => {
                const selected = category === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => setCategory(item)}
                    aria-pressed={selected}
                    className={cn(
                      'min-h-9 shrink-0 rounded-full border px-3.5 text-sm font-medium transition-[background-color,color,border-color,transform] duration-300 [transition-timing-function:cubic-bezier(0.2,0.8,0.2,1)] active:scale-95',
                      selected
                        ? 'border-navy bg-navy text-white'
                        : 'border-navy/15 bg-white text-navy hover:bg-navy-50',
                    )}
                  >
                    {item === 'All' ? t('menu.all') : item}
                  </button>
                );
              })}
            </div>
          ) : null}

          {menu.items.length === 0 ? (
            <EmptyState
              icon={Store}
              title="Nothing on the menu right now"
              description="This cafeteria has no dishes available right now. Try another cafeteria."
              action={
                <Button size="sm" onClick={resetToScan}>
                  <ScanLine aria-hidden />
                  Scan another cafeteria
                </Button>
              }
            />
          ) : (
            <>
              <h2 className="sr-only">{category === 'All' ? 'All dishes' : category}</h2>
              {visibleItems.length === 0 ? (
                <p className="py-8 text-center text-sm text-ink-muted">
                  No dishes match &ldquo;{query.trim()}&rdquo;.
                </p>
              ) : null}
              <div key={category} className="stagger-in grid grid-cols-2 gap-3 pb-28 sm:grid-cols-3 lg:grid-cols-4 lg:pb-0">
                {visibleItems.map((item, index) => (
                  <FoodProductCard
                    key={item.id}
                    variant="student"
                    item={item}
                    quantity={cart[item.id] ?? 0}
                    maxQuantity={10}
                    onAdd={() => changeQuantity(item.id, (cart[item.id] ?? 0) + 1)}
                    onRemove={() => changeQuantity(item.id, (cart[item.id] ?? 0) - 1)}
                    priority={index < 2}
                    revealIndex={index}
                  />
                ))}
              </div>
            </>
          )}

          {itemCount > 0 ? (
            <div className="fixed inset-x-0 bottom-[calc(92px+env(safe-area-inset-bottom))] z-20 px-4 lg:sticky lg:bottom-6 lg:px-0">
              <button
                key={itemCount}
                type="button"
                onClick={() => setReviewOpen(true)}
                className="mx-auto flex min-h-14 w-full max-w-lg animate-order-in items-center gap-3 rounded-2xl bg-navy px-4 py-2.5 text-left text-white shadow-lift transition-transform active:scale-[0.99]"
                aria-label={`Review order: ${itemCount} ${itemCount === 1 ? 'item' : 'items'}, ${formatTZS(subtotal)}`}
              >
                <span className="flex h-8 min-w-8 items-center justify-center rounded-full bg-gold px-2 text-sm font-bold text-navy tabular">
                  {itemCount}
                </span>
                <span className="flex-1 text-sm font-semibold">{t('menu.review')}</span>
                <span className="text-sm font-semibold tabular">{formatTZS(subtotal)}</span>
                <ChevronRight className="h-4 w-4 text-gold" aria-hidden />
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {phase === 'payment' && order ? (
        <section className="page-enter mx-auto w-full max-w-lg space-y-4">
          <PageHeader
            eyebrow={order.paymentTest ? 'Kupon test gateway' : 'Mobile money'}
            title={order.paymentTest ? 'Payment is processing' : 'Approve the payment on your phone'}
            description={
              order.paymentTest
                ? 'Kupon automatically records the test payment lifecycle. No mobile-money request is sent.'
                : 'A prompt was sent to your phone. Enter your mobile money PIN to pay. Your coupon appears as soon as the payment is confirmed.'
            }
          />
          <Card className="p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-700">
                <Smartphone className="h-5 w-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  {paymentMessage || 'Kupon is processing this test payment.'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {order.vendor.name} · {formatTZS(order.total)}
                </p>
              </div>
              <Loader2 className="mt-1 h-4 w-4 shrink-0 animate-spin text-primary-600" aria-hidden />
            </div>
            <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
              Kupon will record receipt and confirmation automatically. This test does not charge
              or hold real money, and it will not stop you from placing another order.
            </p>
            <ol className="mt-4 space-y-2" aria-label="Test payment progress">
              {PAYMENT_STAGES.map((stage, index) => {
                const currentIndex = PAYMENT_STAGES.findIndex(
                  (entry) => entry.id === order.paymentStage,
                );
                const complete = currentIndex >= index;
                return (
                  <li
                    key={stage.id}
                    className={cn(
                      'flex items-center gap-2 text-xs',
                      complete ? 'font-semibold text-primary-700' : 'text-slate-400',
                    )}
                  >
                    <CheckCircle2
                      className={cn('h-4 w-4', complete ? 'text-emerald-600' : 'text-slate-300')}
                      aria-hidden
                    />
                    {stage.label}
                    {stage.id === order.paymentStage ? (
                      <span className="ml-auto rounded-full bg-primary-50 px-2 py-0.5 text-[10px] uppercase">
                        Current
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 text-center text-xs font-semibold tabular text-amber-700">
              {testPaymentSecondsRemaining(order.createdAt, clockNow) > 0
                ? `Expires in ${testPaymentSecondsRemaining(order.createdAt, clockNow)} seconds`
                : 'Expiring now'}
            </p>
          </Card>
          <Button type="button" className="w-full" onClick={resetToScan}>
            <ScanLine aria-hidden />
            Continue shopping
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link href="/student/history">View payment history</Link>
          </Button>
        </section>
      ) : null}

      {phase === 'payment-failed' && order ? (
        <section className="page-enter mx-auto w-full max-w-lg space-y-4">
          <PageHeader
            eyebrow="Payment not confirmed"
            title="No coupon was issued"
            description="The test gateway did not confirm this payment. No real money was collected and no coupon was issued."
          />
          <Card className="p-5">
            <p className="text-sm font-semibold text-slate-900">{order.vendor.name}</p>
            <p className="mt-1 text-sm tabular text-slate-600">{formatTZS(order.total)}</p>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              The simulated transaction did not reach a confirmed state. The order cannot be collected.
            </p>
          </Card>
          <Button onClick={resetToScan} className="w-full">
            <ScanLine aria-hidden />
            Choose a meal again
          </Button>
        </section>
      ) : null}

      {phase === 'coupon' && order ? (
        <div key="coupon" className="page-enter space-y-4">
          <OrderTracker order={order} onCancel={() => cancelOrder(order)} />
          {order.cafeteriaNotice ? <CafeteriaNoticeAlert notice={order.cafeteriaNotice} /> : null}
          {order.status === 'AWAITING_PAYMENT' ? (
            <Card className="space-y-4 p-5">
              <div>
                <p className="text-sm font-semibold text-slate-900">{order.vendor.name}</p>
                <p className="mt-1 text-sm tabular text-slate-600">{formatTZS(order.total)}</p>
              </div>
              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-primary-100 bg-white p-3">
                <input
                  type="checkbox"
                  checked={useCredit}
                  onChange={(event) => setUseCredit(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                />
                <span className="flex-1 text-xs">
                  <span className="block font-semibold text-slate-800">Use cafeteria credit</span>
                  <span className="mt-0.5 block text-slate-500">
                    {menu?.vendor.id === order.vendor.id
                      ? `Up to ${formatTZS(menu.student.cafeteriaCreditBalance)} at this cafeteria.`
                      : 'Any available credit will be applied at this cafeteria before payment.'}
                  </span>
                </span>
              </label>
              <Button
                type="button"
                className="w-full"
                disabled={submitting}
                loading={submitting}
                onClick={() => void payApprovedOrder(order)}
              >
                <Smartphone aria-hidden />
                Pay {formatTZS(order.total)} and get coupon
              </Button>
              <p className="text-center text-[11px] text-ink-muted">
                Pilot: payments are simulated. No money leaves your phone.
              </p>
            </Card>
          ) : (order.status === 'PENDING' || order.status === 'VERIFIED') && order.couponCode ? (
            <FoodCoupon order={order} onNewOrder={resetToScan} />
          ) : order.status === 'PENDING' ? null : order.status === 'VERIFIED' ? (
            <FoodCoupon order={order} onNewOrder={resetToScan} />
          ) : order.status === 'AWAITING_ACCEPTANCE' ? null : (
            <Card className="p-5 text-sm text-slate-600">
              No payment was taken for this order.
            </Card>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Button asChild variant="outline">
              <Link href="/student">Back home</Link>
            </Button>
            <Button onClick={resetToScan}>
              <ScanLine aria-hidden />
              Order something else
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog
        open={reviewOpen}
        onOpenChange={(value) => {
          if (!submitting) setReviewOpen(value);
        }}
      >
        <DialogContent>
          {submitting ? (
            <PayingPanel />
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>Review order</DialogTitle>
                <DialogDescription>
                  {menu?.vendor.name}
                  {menu ? ` • ${menu.vendor.code}` : ''} • {itemCount}{' '}
                  {itemCount === 1 ? 'item' : 'items'}
                </DialogDescription>
              </DialogHeader>

              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {cartEntries.map(({ item, quantity }) => (
                  <div key={item.id} className="flex items-center gap-2.5">
                    <FoodThumb
                      imageUrl={item.imageUrl}
                      name={item.name}
                      className="h-9 w-9 rounded-lg"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-slate-800">{item.name}</p>
                      <p className="text-[10px] text-slate-400">
                        {formatTZS(item.price)} × {quantity}
                      </p>
                    </div>
                    <span className="tabular text-xs font-semibold text-slate-700">
                      {formatTZS(item.price * quantity)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="font-semibold tabular text-slate-900">{formatTZS(subtotal)}</span>
                </div>
                {menu && menu.student.cafeteriaCreditBalance > 0 ? (
                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-primary-100 bg-white p-3">
                    <input
                      type="checkbox"
                      checked={useCredit}
                      onChange={(event) => setUseCredit(event.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
                    />
                    <span className="flex-1">
                      <span className="block font-semibold text-slate-800">
                        Use {menu.vendor.name} credit
                      </span>
                      <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">
                        Up to {formatTZS(menu.student.cafeteriaCreditBalance)}. Credit is limited to
                        this cafeteria.
                      </span>
                    </span>
                  </label>
                ) : null}
                {cafeteriaCreditUsed > 0 ? (
                  <div className="flex justify-between gap-3 text-emerald-700">
                    <span>Cafeteria credit</span>
                    <span className="font-semibold tabular">− {formatTZS(cafeteriaCreditUsed)}</span>
                  </div>
                ) : null}
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-1.5">
                  <span className="text-slate-500">
                    {amountDue > 0 ? 'Amount due' : 'Due after credit'}
                  </span>
                  <span className="font-semibold tabular text-slate-900">{formatTZS(amountDue)}</span>
                </div>
                {amountDue > 0 ? (
                  <>
                    <div className="flex justify-between gap-3 text-slate-500">
                      <span>API fee (2.5%)</span>
                      <span className="font-semibold tabular">{formatTZS(apiFeeEstimate)}</span>
                    </div>
                    <div className="flex justify-between gap-3 border-t border-slate-200 pt-1.5">
                      <span className="font-semibold text-slate-700">Total to pay</span>
                      <span className="font-semibold tabular text-slate-900">
                        {formatTZS(totalChargedEstimate)}
                      </span>
                    </div>
                  </>
                ) : null}
              </div>

              <Alert variant="warning">
                Nothing is charged yet. You pay only after the cafeteria confirms the food is available. Test gateway: no real money moves.
              </Alert>
              {menu?.vendor.hours.closesAt ? (
                <Alert variant="info" title={`Collect before ${menu.vendor.hours.closesAt}`}>
                  {menu.vendor.name} closes at {menu.vendor.hours.closesAt}. Coupons not collected by closing time expire and are not refunded.
                </Alert>
              ) : null}

              {noteOpen || note ? (
                <div className="space-y-1.5">
                  <Label htmlFor="order-note">Note for the cafeteria</Label>
                  <Textarea
                    id="order-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value.slice(0, 160))}
                    placeholder="For example: no chilli, one extra chapati…"
                    className="min-h-[72px]"
                  />
                  <p className="text-right text-[10px] tabular text-ink-muted">{note.length}/160</p>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setNoteOpen(true)}
                  className="min-h-10 self-start text-sm font-semibold text-primary-700 hover:text-primary-800"
                >
                  + Add a note for the cafeteria
                </button>
              )}

              {formError ? (
                <Alert variant="danger" title="Payment did not go through">
                  {formError}
                </Alert>
              ) : null}

              <DialogFooter>
                <Button variant="outline" onClick={() => setReviewOpen(false)} disabled={submitting}>
                  Cancel
                </Button>
                <Button onClick={() => void submitOrder()} loading={submitting} disabled={!canPay}>
                  <UtensilsCrossed aria-hidden />
                  Send food request
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

    </div>
  );
}
