import { z } from 'zod';
import { auditLog } from '@/lib/audit';
import { fail, ok, parseJson } from '@/lib/api';
import { prisma } from '@/lib/db';
import { tooManyRequests } from '@/lib/errors';
import { rateLimit } from '@/lib/rate-limit';
import { requireVendorAccess } from '../_lib/access';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const profileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, 'Use at least 3 characters.')
    .max(60, 'Keep the name under 60 characters.'),
  description: z
    .string()
    .trim()
    .max(90, 'Keep it under 90 characters.')
    .optional()
    .default(''),
});

/**
 * PATCH /api/vendor/profile: the cafeteria name and one-line description that
 * students see in the cafeteria list and on their orders.
 */
export async function PATCH(request: Request) {
  try {
    const { user, vendor, universityId } = await requireVendorAccess();
    const limit = await rateLimit(`vendor:profile:${vendor.id}`, 20, 60 * 60_000);
    if (!limit.allowed) throw tooManyRequests('Too many changes. Try again later.');
    const input = await parseJson(request, profileSchema);
    const description = input.description || 'Campus cafeteria';

    const before = await prisma.vendor.findUnique({
      where: { id: vendor.id },
      select: { name: true, description: true },
    });
    const updated = await prisma.vendor.update({
      where: { id: vendor.id },
      data: { name: input.name, description },
      select: { name: true, description: true },
    });
    await auditLog({
      actorId: user.id,
      universityId,
      action: 'VENDOR_PROFILE_UPDATED',
      entity: 'Vendor',
      entityId: vendor.id,
      metadata: { from: before, to: updated },
    });
    return ok(updated);
  } catch (error) {
    return fail(error);
  }
}
