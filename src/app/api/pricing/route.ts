import { NextResponse, NextRequest } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';
import { nairaToKobo } from '@/lib/money';
import { hasPricingActiveColumn } from '@/lib/pricing-columns';

const pricingUpdatesSchema = z.object({
  updates: z
    .array(
      z.object({
        id: z.string().min(1),
        unitPrice: z.number().finite().positive(),
        // Omit to leave a price as it is; send it to retire or revive an item.
        isActive: z.boolean().optional(),
      })
    )
    .min(1),
});

/**
 * GET /api/pricing - public price list.
 *
 * Only active items. A retired item stops appearing here and stops being
 * orderable, while the row itself survives for past orders. `?all=true`
 * (admin) returns everything, including retired items, so they can be
 * revived.
 */
export async function GET(request: NextRequest) {
  try {
    const includeInactive = request.nextUrl.searchParams.get('all') === 'true';
    // Until the isActive migration has run, every price is available — the
    // alternative is a 500 on the public price list, which is far worse.
    const canRetire = await hasPricingActiveColumn();
    const pricing = await prisma.pricing.findMany({
      where: includeInactive || !canRetire ? undefined : { isActive: true },
      orderBy: [{ serviceType: 'asc' }, { itemName: 'asc' }],
    });
    return NextResponse.json({ pricing }, { status: 200 });
  } catch (error: any) {
    console.error('Get pricing error:', error);
    return NextResponse.json({ error: 'Failed to fetch pricing' }, { status: 500 });
  }
}

/**
 * PUT /api/pricing - Update pricing (admin only)
 */
export async function PUT(request: NextRequest) {
  const auth = await requireRole(request, ['ADMIN']);
  if (!auth.ok) return auth.response;

  try {
    const { updates } = pricingUpdatesSchema.parse(await request.json());
    const canRetire = await hasPricingActiveColumn();
    if (!canRetire && updates.some((u) => u.isActive !== undefined)) {
      return NextResponse.json(
        {
          error:
            'Retiring a price is unavailable until the database migration runs. Prices can still be updated.',
        },
        { status: 409 }
      );
    }

    // Update each pricing
    const updatedPricing = await Promise.all(
      updates.map(async (update) => {
        return await prisma.pricing.update({
          where: { id: update.id },
          data: {
            unitPrice: update.unitPrice,
            unitPriceKobo: nairaToKobo(update.unitPrice),
            ...(update.isActive === undefined || !canRetire ? {} : { isActive: update.isActive }),
          },
        });
      })
    );

    return NextResponse.json(
      { message: 'Pricing updated successfully', pricing: updatedPricing },
      { status: 200 }
    );
  } catch (error) {
    console.error('Update pricing error:', error);
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Invalid pricing update', details: error.issues },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: 'Failed to update pricing' }, { status: 500 });
  }
}
