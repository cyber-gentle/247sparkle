import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/db';
import { requireSession } from '@/lib/api-auth';
import { RIDER_TASK_FEE_NAIRA } from '@/lib/commission-rates';
import {
  getCustomerOrderStatus,
  getCustomerProgressStage,
  getDropoffStage,
} from '@/lib/customer-order-status';
import { isDropoffOrder } from '@/lib/dropoff';
import { addressArea } from '@/lib/address-area';
import { customerRequestOption } from '@/lib/cancellations';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSession(request);
  if (!auth.ok) return auth.response;

  try {
    const userId = auth.session.userId;
    const userRole = auth.session.role;

    const { id } = await params;

    const order = await prisma.order.findUnique({
      where: { id },
      include: {
        customer: {
          include: {
            user: {
              select: {
                fullName: true,
                email: true,
                phone: true,
              },
            },
          },
        },
        items: true,
        rider: {
          include: {
            user: {
              select: {
                fullName: true,
                phone: true,
              },
            },
          },
        },
        partner: {
          include: {
            user: {
              select: {
                fullName: true,
                phone: true,
              },
            },
          },
        },
        certificate: true,
        cancellation: {
          select: {
            id: true,
            type: true,
            status: true,
            reason: true,
            createdAt: true,
            adminNote: true,
          },
        },
        commissions: {
          select: {
            riderId: true,
            amount: true,
            rider: {
              select: {
                userId: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json({ error: 'Order not found' }, { status: 404 });
    }

    const isAuthorized =
      userRole === 'ADMIN' ||
      (userRole === 'CUSTOMER' && order.customer.userId === userId) ||
      (userRole === 'RIDER' &&
        (order.rider?.userId === userId ||
          order.commissions?.some((c) => c.rider?.userId === userId))) ||
      (userRole === 'PARTNER' && order.partner?.userId === userId);

    if (!isAuthorized) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    // Customers receive a deliberately limited response; staff roles retain
    // operational data below. The payment reference is needed for callback verification.
    if (userRole === 'CUSTOMER') {
      return NextResponse.json(
        {
          order: {
            id: order.id,
            serviceType: order.serviceType,
            status: getCustomerOrderStatus(order.status, order.serviceType, order.pickupOption),
            progressStage: getCustomerProgressStage(order.status),
            paymentStatus: order.paymentStatus,
            paystackReference: order.paystackReference,
            totalAmount: order.totalAmount,
            createdAt: order.createdAt,
            pickupOption: order.pickupOption,
            pickupAddress: order.pickupAddress,
            deliveryAddress: order.deliveryAddress,
            scheduledDate: order.scheduledDate,
            scheduledTime: order.scheduledTime,
            // Drop-off: the customer is the one moving the items, so they need
            // to know where. The shop is shown only once it has accepted; until
            // then it can still decline and the address would change.
            isDropoff: isDropoffOrder(order),
            dropoffStage: isDropoffOrder(order) ? getDropoffStage(order.status) : null,
            dropoffShop:
              isDropoffOrder(order) && order.partner && order.partnerAcceptedAt
                ? {
                    businessName: order.partner.businessName,
                    address: order.partner.address,
                    phone: order.partner.user.phone,
                    openingTime: order.partner.openingTime,
                    closingTime: order.partner.closingTime,
                  }
                : null,
            rider: order.rider
              ? { fullName: order.rider.user.fullName, phone: order.rider.user.phone }
              : null,
            items: order.items.map((item) => ({
              id: item.id,
              itemName: item.itemName,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              subtotal: item.subtotal,
              isWhiteGroup: item.isWhiteGroup,
            })),
            requestOption: customerRequestOption(order),
            cancellation: order.cancellation
              ? {
                  id: order.cancellation.id,
                  type: order.cancellation.type,
                  status: order.cancellation.status,
                  reason: order.cancellation.reason,
                  adminNote: order.cancellation.adminNote,
                  createdAt: order.cancellation.createdAt,
                }
              : null,
            certificate: order.certificate
              ? {
                  certificateNumber: order.certificate.certificateNumber,
                  issuedAt: order.certificate.issuedAt,
                  propertyType: order.certificate.propertyType,
                  propertyAddress: order.certificate.propertyAddress,
                }
              : null,
          },
        },
        { status: 200 }
      );
    }

    const isRider = userRole === 'RIDER';
    const riderCommission = isRider
      ? order.commissions?.find((c) => c.rider?.userId === userId)
      : null;
    const taskFee = isRider ? (riderCommission?.amount ?? RIDER_TASK_FEE_NAIRA) : undefined;

    // Offered to this rider but not taken: enough to decide, not who it is for.
    const undecided = isRider && order.rider?.userId === userId && !order.riderAcceptedAt;

    // Format the response
    const formattedOrder = {
      id: order.id,
      serviceType: order.serviceType,
      status: order.status,
      paymentStatus: order.paymentStatus,
      // Needed by the order page to verify payment after returning from
      // Paystack checkout (the callback_url lands there with ?payment=return).
      paystackReference: isRider ? undefined : order.paystackReference,
      // Total amount is confidential: never exposed to riders.
      totalAmount: isRider ? undefined : order.totalAmount,
      taskFee,
      // A rider offered the job sees it as waiting for their answer.
      riderAcceptedAt: isRider ? order.riderAcceptedAt : undefined,
      riderResponseDueAt: isRider ? order.riderResponseDueAt : undefined,
      createdAt: order.createdAt,
      pickupOption: order.pickupOption,
      pickupAddress: undecided ? addressArea(order.pickupAddress) : order.pickupAddress,
      deliveryAddress: undecided ? addressArea(order.deliveryAddress) : order.deliveryAddress,
      scheduledDate: order.scheduledDate,
      scheduledTime: order.scheduledTime,
      items: order.items.map((item) => ({
        id: item.id,
        itemName: item.itemName,
        quantity: item.quantity,
        unitPrice: isRider ? undefined : item.unitPrice,
        subtotal: isRider ? undefined : item.subtotal,
        isWhiteGroup: item.isWhiteGroup,
      })),
      customer: undecided
        ? null
        : {
            fullName: order.customer.user.fullName,
            email: order.customer.user.email,
            phone: order.customer.user.phone,
          },
      rider: order.rider
        ? {
            id: order.rider.id,
            fullName: order.rider.user.fullName,
            phone: order.rider.user.phone,
            availabilityStatus: order.rider.availabilityStatus,
          }
        : null,
      partner: order.partner
        ? {
            id: order.partner.id,
            businessName: order.partner.businessName,
            address: order.partner.address,
            phone: order.partner.user.phone,
          }
        : null,
      certificate: order.certificate
        ? {
            certificateNumber: order.certificate.certificateNumber,
            issuedAt: order.certificate.issuedAt,
            propertyType: order.certificate.propertyType,
            propertyAddress: order.certificate.propertyAddress,
          }
        : null,
    };

    return NextResponse.json({ order: formattedOrder }, { status: 200 });
  } catch (error: any) {
    console.error('Get order error:', error);
    return NextResponse.json({ error: 'Failed to fetch order' }, { status: 500 });
  }
}
