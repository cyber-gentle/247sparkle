import { describe, expect, it } from 'vitest';
import prisma from '@/lib/db';
import {
  authenticatedJsonRequest,
  createCustomer,
  createPaidUnassignedOrder,
  createRider,
} from './helpers';
import { GET as riderJobs } from '@/app/api/riders/jobs/route';
import { POST as acceptJob } from '@/app/api/riders/jobs/[id]/accept/route';
import { POST as updateOrderStatus } from '@/app/api/orders/[id]/status/route';

describe('database-backed rider fulfilment routes', () => {
  it('lists jobs by when they are booked for, with the time window', async () => {
    const { customer } = await createCustomer();
    const { user } = await createRider();
    const book = async (date: string | null, scheduledTime: string | null) => {
      const { id } = await createPaidUnassignedOrder(customer.id);
      await prisma.order.update({
        where: { id },
        data: { scheduledDate: date ? new Date(date) : null, scheduledTime },
      });
      return id;
    };
    const unscheduled = await book(null, null);
    const later = await book('2026-12-30', '09:00');
    const afternoon = await book('2026-12-28', '13:00');
    const morning = await book('2026-12-28', '09:00');

    const response = await riderJobs(
      await authenticatedJsonRequest(
        '/api/riders/jobs',
        { userId: user.id, email: user.email, role: 'RIDER' },
        undefined,
        'GET'
      )
    );
    const { jobs } = await response.json();

    expect(jobs.map((job: { id: string }) => job.id)).toEqual([
      morning,
      afternoon,
      later,
      unscheduled,
    ]);
    expect(jobs[0]).toMatchObject({ scheduledTime: '09:00' });
  });

  it('enforces rider approval and job-id matching before atomically accepting a job', async () => {
    const { customer } = await createCustomer();
    const order = await createPaidUnassignedOrder(customer.id);
    const unapproved = await createRider({ approvalStatus: 'PENDING' });
    const approved = await createRider({ availabilityStatus: 'OFF_DUTY' });

    const denied = await acceptJob(
      await authenticatedJsonRequest(
        `/api/riders/jobs/${order.id}/accept`,
        { userId: unapproved.user.id, email: unapproved.user.email, role: 'RIDER' },
        { orderId: order.id }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(denied.status).toBe(403);

    const mismatch = await acceptJob(
      await authenticatedJsonRequest(
        `/api/riders/jobs/${order.id}/accept`,
        { userId: approved.user.id, email: approved.user.email, role: 'RIDER' },
        { orderId: 'different-order-id' }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(mismatch.status).toBe(400);

    const accepted = await acceptJob(
      await authenticatedJsonRequest(
        `/api/riders/jobs/${order.id}/accept`,
        { userId: approved.user.id, email: approved.user.email, role: 'RIDER' },
        { orderId: order.id }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(accepted.status).toBe(200);

    const duplicate = await acceptJob(
      await authenticatedJsonRequest(
        `/api/riders/jobs/${order.id}/accept`,
        { userId: approved.user.id, email: approved.user.email, role: 'RIDER' },
        { orderId: order.id }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(duplicate.status).toBe(409);
    expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({
      riderId: approved.rider.id,
      status: 'RIDER_ASSIGNED',
    });
    expect(await prisma.rider.findUnique({ where: { id: approved.rider.id } })).toMatchObject({
      availabilityStatus: 'WORKING',
    });
  });

  it('allows an assigned rider through valid transitions, blocks other riders, and permits an admin override', async () => {
    const { customer } = await createCustomer();
    const order = await createPaidUnassignedOrder(customer.id);
    const assigned = await createRider({ fullName: 'Assigned Rider' });
    const other = await createRider({ fullName: 'Other Rider' });
    await prisma.order.update({
      where: { id: order.id },
      data: { riderId: assigned.rider.id, status: 'RIDER_ASSIGNED', riderAcceptedAt: new Date() },
    });

    const pickedUp = await updateOrderStatus(
      await authenticatedJsonRequest(
        `/api/orders/${order.id}/status`,
        { userId: assigned.user.id, email: assigned.user.email, role: 'RIDER' },
        { status: 'PICKED_UP' }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(pickedUp.status).toBe(200);

    const forbidden = await updateOrderStatus(
      await authenticatedJsonRequest(
        `/api/orders/${order.id}/status`,
        { userId: other.user.id, email: other.user.email, role: 'RIDER' },
        { status: 'IN_CLEANING' }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(forbidden.status).toBe(403);

    const invalid = await updateOrderStatus(
      await authenticatedJsonRequest(
        `/api/orders/${order.id}/status`,
        { userId: assigned.user.id, email: assigned.user.email, role: 'RIDER' },
        { status: 'COMPLETED' }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(invalid.status).toBe(409);

    const admin = await prisma.user.create({
      data: {
        fullName: 'Integration Admin',
        email: 'admin@example.test',
        passwordHash: 'not-used-by-this-fixture',
        role: 'ADMIN',
      },
    });
    const updatedByAdmin = await updateOrderStatus(
      await authenticatedJsonRequest(
        `/api/orders/${order.id}/status`,
        { userId: admin.id, email: admin.email, role: 'ADMIN' },
        { status: 'IN_CLEANING' }
      ),
      { params: Promise.resolve({ id: order.id }) }
    );
    expect(updatedByAdmin.status).toBe(200);
    expect(await prisma.order.findUnique({ where: { id: order.id } })).toMatchObject({
      status: 'IN_CLEANING',
    });
  });
});
