import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';

const addressSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, 'Give the address a name')
    .max(30, 'Keep the name under 30 characters'),
  address: z.string().trim().min(5, 'The address is too short').max(300),
  latitude: z.number().optional(),
  longitude: z.number().optional(),
  isDefault: z.boolean().optional(),
});

type Resolved = { ok: false; response: NextResponse } | { ok: true; customer: { id: string } };

async function customerForRequest(request: NextRequest): Promise<Resolved> {
  const auth = await requireRole(request, ['CUSTOMER']);
  if (!auth.ok) return { ok: false, response: auth.response };

  const customer = await prisma.customer.findUnique({ where: { userId: auth.session.userId } });
  if (!customer) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Customer not found' }, { status: 404 }),
    };
  }
  return { ok: true, customer };
}

export async function GET(request: NextRequest) {
  try {
    const resolved = await customerForRequest(request);
    if (!resolved.ok) return resolved.response;
    const { customer } = resolved;

    const addresses = await prisma.savedAddress.findMany({
      where: { customerId: customer.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });

    return NextResponse.json({ addresses });
  } catch (error) {
    console.error('Get addresses error:', error);
    return NextResponse.json({ error: 'Failed to fetch addresses' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const resolved = await customerForRequest(request);
    if (!resolved.ok) return resolved.response;
    const { customer } = resolved;

    const body = await request.json();
    const parsed = addressSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid address' },
        { status: 400 }
      );
    }
    const validatedData = parsed.data;

    // The customer names their own address; nothing is saved on their behalf.
    const duplicate = await prisma.savedAddress.findFirst({
      where: { customerId: customer.id, address: validatedData.address },
    });
    if (duplicate) {
      return NextResponse.json({ error: 'You have already saved this address' }, { status: 409 });
    }

    // The first address becomes the default automatically; after that only an
    // explicit choice moves the default.
    const existingCount = await prisma.savedAddress.count({
      where: { customerId: customer.id },
    });
    const makeDefault = validatedData.isDefault || existingCount === 0;

    const address = await prisma.savedAddress.create({
      data: {
        customerId: customer.id,
        label: validatedData.label,
        address: validatedData.address,
        latitude: validatedData.latitude,
        longitude: validatedData.longitude,
        isDefault: makeDefault,
      },
    });

    if (makeDefault) {
      await prisma.savedAddress.updateMany({
        where: { customerId: customer.id, id: { not: address.id } },
        data: { isDefault: false },
      });
    }

    return NextResponse.json({ address }, { status: 201 });
  } catch (error) {
    console.error('Create address error:', error);
    return NextResponse.json({ error: 'Failed to create address' }, { status: 500 });
  }
}
