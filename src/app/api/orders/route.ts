import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import prisma from '@/lib/db';
import { hasPricingActiveColumn } from '@/lib/pricing-columns';
import { requireRole } from '@/lib/api-auth';
import { RATE_LIMIT_POLICIES, rateLimitRequest } from '@/lib/api-rate-limit';
import { koboToNaira, nairaToKobo } from '@/lib/money';
import { MIN_HOME_PICKUP_KOBO, MIN_HOME_PICKUP_NAIRA } from '@/lib/commission-rates';
import { initializePayment } from '@/lib/paystack';
import { randomUUID } from 'node:crypto';
import { paymentCallbackUrl } from '@/lib/payment-callback';
import { getCustomerOrderStatus } from '@/lib/customer-order-status';

const createOrderSchema = z.object({
  serviceType: z.enum(['LAUNDRY', 'HOME_CLEANING', 'OFFICE_CLEANING', 'FUMIGATION']),
  pickupOption: z.enum(['HOME_PICKUP', 'PARTNER_DROPOFF', 'ON_SITE']).optional(),
  pickupAddress: z.string().optional(),
  deliveryAddress: z.string().optional(),
  scheduledDate: z.string().optional(), // YYYY-MM-DD
  scheduledTime: z.string().optional(), // HH:MM
  items: z
    .array(
      z.object({
        itemName: z.string(),
        quantity: z.number().min(1),
        isWhiteGroup: z.boolean().default(false),
      })
    )
    .optional(),
  propertyType: z.string().optional(), // For fumigation
});

export async function POST(request: NextRequest) {
  const limited = await rateLimitRequest(request, 'order-mutation', RATE_LIMIT_POLICIES.mutation);
  if (limited) return limited;

  const auth = await requireRole(request, ['CUSTOMER']);
  if (!auth.ok) return auth.response;

  try {
    const userId = auth.session.userId;

    const body = await request.json();
    const validatedData = createOrderSchema.parse(body);

    // Get customer
    const customer = await prisma.customer.findUnique({
      where: { userId },
    });

    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    // Get user email for payment
    const user = await prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Calculate total amount server-side from the Pricing table. Any item the
    // pricing table doesn't know is a hard error — silently skipping it would
    // create underpriced (or zero-priced) orders.
    let totalKobo = 0;
    const pricedItems: {
      itemName: string;
      quantity: number;
      isWhiteGroup: boolean;
      unitPrice: number;
      unitPriceKobo: number;
      subtotal: number;
      subtotalKobo: number;
    }[] = [];

    if (validatedData.serviceType === 'LAUNDRY') {
      if (!validatedData.items || validatedData.items.length === 0) {
        return NextResponse.json(
          { error: 'A laundry order must contain at least one item' },
          { status: 400 }
        );
      }

      // Fetch all pricing rows in one query, then look up in memory (avoids N+1).
      const itemNames = validatedData.items.map((i) => i.itemName);
      const pricingRows = await prisma.pricing.findMany({
        // A retired item is not orderable: it must not be priced, even if a
        // stale page still offers it. Guarded because the column arrives with
        // a migration, and code must not break ordering when it has not run.
        where: {
          serviceType: 'LAUNDRY',
          itemName: { in: itemNames },
          ...((await hasPricingActiveColumn()) ? { isActive: true } : {}),
        },
      });
      const pricingMap = new Map(pricingRows.map((p) => [p.itemName, p]));

      for (const item of validatedData.items) {
        const pricing = pricingMap.get(item.itemName);

        if (!pricing) {
          return NextResponse.json({ error: `Unknown item: ${item.itemName}` }, { status: 400 });
        }

        const unitPriceKobo = pricing.unitPriceKobo || nairaToKobo(pricing.unitPrice);
        const subtotalKobo = unitPriceKobo * item.quantity;
        totalKobo += subtotalKobo;
        pricedItems.push({
          itemName: item.itemName,
          quantity: item.quantity,
          isWhiteGroup: item.isWhiteGroup,
          unitPrice: koboToNaira(unitPriceKobo),
          unitPriceKobo,
          subtotal: koboToNaira(subtotalKobo),
          subtotalKobo,
        });
      }
    } else if (validatedData.serviceType === 'FUMIGATION') {
      const pricing = await prisma.pricing.findFirst({
        where: {
          serviceType: 'FUMIGATION',
          itemName: validatedData.propertyType,
          ...((await hasPricingActiveColumn()) ? { isActive: true } : {}),
        },
      });

      if (!pricing) {
        return NextResponse.json(
          { error: 'Unknown property type for fumigation' },
          { status: 400 }
        );
      }

      totalKobo = pricing.unitPriceKobo || nairaToKobo(pricing.unitPrice);
      pricedItems.push({
        itemName: validatedData.propertyType!,
        quantity: 1,
        isWhiteGroup: false,
        unitPrice: koboToNaira(totalKobo),
        unitPriceKobo: totalKobo,
        subtotal: koboToNaira(totalKobo),
        subtotalKobo: totalKobo,
      });
    } else {
      // HOME_CLEANING / OFFICE_CLEANING have no pricing rows — they're
      // quotation-based. Refuse instead of creating an unpayable ₦0 order.
      return NextResponse.json(
        {
          error:
            'Cleaning services are priced per request. Please use the contact page to request a quotation.',
        },
        { status: 400 }
      );
    }

    if (totalKobo <= 0) {
      return NextResponse.json({ error: 'Order total could not be determined' }, { status: 400 });
    }

    if (
      validatedData.serviceType === 'LAUNDRY' &&
      validatedData.pickupOption !== 'PARTNER_DROPOFF' &&
      totalKobo < MIN_HOME_PICKUP_KOBO
    ) {
      return NextResponse.json(
        {
          error: `Home pickup needs an order of at least ₦${MIN_HOME_PICKUP_NAIRA.toLocaleString('en-NG')}. Add more items, or choose partner drop-off.`,
        },
        { status: 400 }
      );
    }

    // Determine pickup and address values based on service type
    const isFumigation = validatedData.serviceType === 'FUMIGATION';
    const pickupOption = isFumigation ? 'ON_SITE' : validatedData.pickupOption;
    const propertyAddress = validatedData.deliveryAddress || validatedData.pickupAddress;

    // Persist the provider reference before making the external request, so
    // even an uncertain initialization remains identifiable and reconcilable.
    const paymentReference = `sparkle_${randomUUID().replace(/-/g, '')}`;
    const order = await prisma.order.create({
      data: {
        customerId: customer.id,
        serviceType: validatedData.serviceType,
        status: 'PENDING',
        paymentStatus: 'UNPAID',
        paystackReference: paymentReference,
        pickupOption,
        pickupAddress: isFumigation ? propertyAddress : validatedData.pickupAddress,
        deliveryAddress: isFumigation ? propertyAddress : validatedData.deliveryAddress,
        scheduledDate: validatedData.scheduledDate
          ? new Date(validatedData.scheduledDate)
          : undefined,
        scheduledTime: validatedData.scheduledTime,
        totalAmount: koboToNaira(totalKobo),
        totalKobo,
        items: pricedItems.length > 0 ? { create: pricedItems } : undefined,
      },
      include: {
        items: true,
      },
    });

    // Addresses are never saved on the customer's behalf. Checkout used to
    // write every pickup address into saved_addresses labelled "Last used",
    // which filled the list with rows the customer never chose. The customer
    // is asked once, on their order page, whether to keep this address.

    // Initialize Paystack payment. The callback_url brings the customer's
    // browser back to their order page, which verifies the payment via
    const callbackUrl = paymentCallbackUrl(request, order.id);
    try {
      const paystackResponse = await initializePayment(
        user.email,
        totalKobo,
        {
          orderId: order.id,
          customerId: customer.id,
        },
        callbackUrl,
        paymentReference
      );
      if (!paystackResponse.status || paystackResponse.data.reference !== paymentReference) {
        throw new Error('Paystack returned an unexpected payment reference');
      }
      await prisma.order.update({
        where: { id: order.id },
        data: { paystackCheckoutUrl: paystackResponse.data.authorization_url },
      });

      return NextResponse.json(
        {
          message: 'Order created successfully',
          order: {
            id: order.id,
            totalAmount: order.totalAmount,
            paymentUrl: paystackResponse.data.authorization_url,
            reference: paystackResponse.data.reference,
          },
        },
        { status: 201 }
      );
    } catch (paymentError: any) {
      console.error('Payment initialization error:', paymentError);

      // Return order created but with payment error
      return NextResponse.json(
        {
          message: 'Order created but payment initialization failed',
          order: {
            id: order.id,
            totalAmount: order.totalAmount,
          },
          error:
            'Payment initialization could not be confirmed. Please contact support before retrying.',
        },
        { status: 202 }
      );
    }
  } catch (error: any) {
    console.error('Create order error:', error);

    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Validation failed', details: error.issues },
        { status: 400 }
      );
    }

    return NextResponse.json({ error: 'Failed to create order' }, { status: 500 });
  }
}

/**
 * GET /api/orders - Get customer's orders
 */
export async function GET(request: NextRequest) {
  const auth = await requireRole(request, ['CUSTOMER']);
  if (!auth.ok) return auth.response;

  try {
    const userId = auth.session.userId;

    const customer = await prisma.customer.findUnique({
      where: { userId },
    });

    if (!customer) {
      return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
    }

    // An explicit allowlist prevents assignment, coordinates and payment internals
    // from leaking through the customer-facing list response.
    const orders = await prisma.order.findMany({
      where: { customerId: customer.id },
      select: {
        id: true,
        serviceType: true,
        status: true,
        paymentStatus: true,
        totalAmount: true,
        createdAt: true,
        pickupAddress: true,
        deliveryAddress: true,
        pickupOption: true,
        scheduledDate: true,
        scheduledTime: true,
        items: {
          select: {
            id: true,
            itemName: true,
            quantity: true,
            unitPrice: true,
            subtotal: true,
            isWhiteGroup: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(
      {
        orders: orders.map((order) => ({
          id: order.id,
          serviceType: order.serviceType,
          status: getCustomerOrderStatus(order.status, order.serviceType, order.pickupOption),
          paymentStatus: order.paymentStatus,
          totalAmount: order.totalAmount,
          createdAt: order.createdAt,
          pickupAddress: order.pickupAddress,
          deliveryAddress: order.deliveryAddress,
          scheduledDate: order.scheduledDate,
          scheduledTime: order.scheduledTime,
          items: order.items.map((item) => ({
            id: item.id,
            itemName: item.itemName,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            subtotal: item.subtotal,
            isWhiteGroup: item.isWhiteGroup,
          })),
        })),
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Get orders error:', error);
    return NextResponse.json({ error: 'Failed to fetch orders' }, { status: 500 });
  }
}
