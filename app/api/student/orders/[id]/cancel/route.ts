import { conflict, notFound, tooManyRequests } from '@/lib/errors';
import { fail, ok } from '@/lib/api';
import { auditLog } from '@/lib/audit';
import { prisma } from '@/lib/db';
import { requireApiUser, requireStudent } from '@/lib/auth';
import { rateLimit } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Only orders nobody has paid for can be cancelled by the student. */
const UNPAID = ['AWAITING_ACCEPTANCE', 'AWAITING_PAYMENT'];

/**
 * POST /api/student/orders/:id/cancel
 *
 * The student withdraws an order that has not been paid yet, for example when
 * the cafeteria never answered. No money moves, so nothing needs refunding.
 * Paid orders still go through a cafeteria credit request instead.
 */
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  try {
    const user = await requireApiUser(['STUDENT']);
    const student = requireStudent(user);
    const limit = await rateLimit(`student:cancel-order:${student.id}`, 10, 60_000);
    if (!limit.allowed) throw tooManyRequests('Too many attempts. Wait a minute and try again.');

    const order = await prisma.order.findFirst({
      where: { id: params.id, studentId: student.id },
      select: { id: true, reference: true, status: true, universityId: true, vendorId: true },
    });
    if (!order) throw notFound('Order not found.');
    if (!UNPAID.includes(order.status)) {
      throw conflict(
        'This order is already paid or closed, so it cannot be cancelled here. For a paid order the cafeteria cannot serve, ask for cafeteria credit under Help.',
      );
    }

    // Guarded update: if the cafeteria accepted or the student paid a moment ago, nothing changes.
    const updated = await prisma.order.updateMany({
      where: { id: order.id, studentId: student.id, status: { in: UNPAID } },
      data: { status: 'CANCELLED' },
    });
    if (updated.count === 0) {
      throw conflict('This order just changed. Refresh to see its latest status.');
    }

    await auditLog({
      actorId: user.id,
      universityId: order.universityId,
      action: 'ORDER_CANCELLED_BY_STUDENT',
      entity: 'Order',
      entityId: order.id,
      metadata: { reference: order.reference, previousStatus: order.status, vendorId: order.vendorId },
    });
    return ok({ id: order.id, status: 'CANCELLED' });
  } catch (error) {
    return fail(error);
  }
}
