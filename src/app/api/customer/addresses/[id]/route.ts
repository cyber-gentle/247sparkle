import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { requireRole } from '@/lib/api-auth';

const updateSchema = z
  .object({
    label: z
      .string()
      .trim()
      .min(1, 'Give the address a name')
      .max(30, 'Keep the name under 30 characters')
      .optional(),
    address: z.string().trim().min(5, 'The address is too short').max(300).optional(),
    isDefault: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, { message: 'Nothing to update' });

type SavedAddress = {
  id: string;
  customerId: string;
  label: string | null;
  address: string;
  latitude: number | null;
  longitude: number | null;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type Resolved =
  | { ok: false; response: NextResponse }
  | { ok: true; customer: { id: string }; address: SavedAddress };

async function ownedAddress(request: NextRequest, id: string): Promise<Resolved> {
  const auth = await requireRole(request, ['CUSTOMER']);
  if (!auth.ok) return { ok: false, response: auth.response };

  const customer = await prisma.customer.findUnique({ where: { userId: auth.session.userId } });
  if (!customer) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Customer not found' }, { status: 404 }),
    };
  }

  const address = await prisma.savedAddress.findUnique({ where: { id } });
  if (!address || address.customerId !== customer.id) {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Address not found' }, { status: 404 }),
    };
  }

  return { ok: true, customer, address: address as SavedAddress };
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const resolved = await ownedAddress(request, id);
    if (!resolved.ok) return resolved.response;
    const { customer, address } = resolved;

    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid address' },
        { status: 400 }
      );
    }

    if (parsed.data.address && parsed.data.address !== address.address) {
      const duplicate = await prisma.savedAddress.findFirst({
        where: { customerId: customer.id, address: parsed.data.address, id: { not: address.id } },
      });
      if (duplicate) {
        return NextResponse.json({ error: 'You have already saved this address' }, { status: 409 });
      }
    }

    const updated = await prisma.savedAddress.update({
      where: { id: address.id },
      data: {
        label: parsed.data.label ?? address.label,
        address: parsed.data.address ?? address.address,
        isDefault: parsed.data.isDefault ?? address.isDefault,
      },
    });

    if (parsed.data.isDefault) {
      await prisma.savedAddress.updateMany({
        where: { customerId: customer.id, id: { not: address.id } },
        data: { isDefault: false },
      });
    }

    return NextResponse.json({ address: updated });
  } catch (error) {
    console.error('Update address error:', error);
    return NextResponse.json({ error: 'Failed to update address' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const resolved = await ownedAddress(request, id);
    if (!resolved.ok) return resolved.response;
    const { address } = resolved;

    await prisma.savedAddress.delete({ where: { id: address.id } });

    // If the deleted address was the default, promote the most recent one so
    // the customer always has a sensible pre-filled choice.
    if (address.isDefault) {
      const next = await prisma.savedAddress.findFirst({
        where: { customerId: address.customerId },
        orderBy: { createdAt: 'desc' },
      });
      if (next) {
        await prisma.savedAddress.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }

    return NextResponse.json({ message: 'Address deleted' });
  } catch (error) {
    console.error('Delete address error:', error);
    return NextResponse.json({ error: 'Failed to delete address' }, { status: 500 });
  }
}
