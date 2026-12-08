import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  customer: { findUnique: vi.fn() },
  savedAddress: {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    count: vi.fn(),
    delete: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ default: db }));
vi.mock('@/lib/api-auth', () => ({
  requireRole: vi.fn(async () => ({ ok: true, session: { userId: 'user-1', role: 'CUSTOMER' } })),
}));

import { GET, POST } from '@/app/api/customer/addresses/route';
import { DELETE, PATCH } from '@/app/api/customer/addresses/[id]/route';

function request(method: string, body?: unknown, id?: string) {
  const url = id
    ? `http://localhost/api/customer/addresses/${id}`
    : 'http://localhost/api/customer/addresses';
  return new NextRequest(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function params(id = 'addr-1') {
  return { params: Promise.resolve({ id }) };
}

const address = {
  id: 'addr-1',
  customerId: 'customer-1',
  label: 'Home',
  address: '12 Upu Road, Otukpo',
  latitude: null,
  longitude: null,
  isDefault: true,
  createdAt: new Date('2026-12-08T10:00:00Z'),
  updatedAt: new Date('2026-12-08T10:00:00Z'),
};

describe('saved addresses belong to the customer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.customer.findUnique.mockResolvedValue({ id: 'customer-1', userId: 'user-1' });
    db.savedAddress.findFirst.mockResolvedValue(null);
    db.savedAddress.count.mockResolvedValue(0);
    db.savedAddress.create.mockResolvedValue(address);
    db.savedAddress.findMany.mockResolvedValue([address]);
    db.savedAddress.findUnique.mockResolvedValue(address);
    db.savedAddress.update.mockResolvedValue(address);
  });

  it('saves an address under the name the customer typed, never a placeholder', async () => {
    const response = await POST(
      request('POST', { label: '  Home  ', address: ' 12 Upu Road, Otukpo ' })
    );
    const data = await response.json();

    expect(response.status).toBe(201);
    expect(db.savedAddress.create).toHaveBeenCalledWith({
      data: {
        customerId: 'customer-1',
        label: 'Home',
        address: '12 Upu Road, Otukpo',
        latitude: undefined,
        longitude: undefined,
        isDefault: true,
      },
    });
    // First address becomes the default automatically.
    expect(db.savedAddress.updateMany).toHaveBeenCalledWith({
      where: { customerId: 'customer-1', id: { not: 'addr-1' } },
      data: { isDefault: false },
    });
    expect(data.address.label).toBe('Home');
  });

  it('rejects an address with no name instead of inventing one like "Last used"', async () => {
    const response = await POST(request('POST', { label: '   ', address: '12 Upu Road, Otukpo' }));

    expect(response.status).toBe(400);
    expect(db.savedAddress.create).not.toHaveBeenCalled();
  });

  it('refuses to save the same address twice', async () => {
    db.savedAddress.findFirst.mockResolvedValueOnce(address);

    const response = await POST(request('POST', { label: 'Gym', address: '12 Upu Road, Otukpo' }));

    expect(response.status).toBe(409);
    expect(db.savedAddress.create).not.toHaveBeenCalled();
  });

  it('does not move the default when a later address is added', async () => {
    db.savedAddress.count.mockResolvedValue(2);

    await POST(request('POST', { label: 'Office', address: '45 GRA, Otukpo' }));

    expect(db.savedAddress.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ isDefault: false }) })
    );
    expect(db.savedAddress.updateMany).not.toHaveBeenCalled();
  });

  it('lets the customer rename a saved address', async () => {
    const response = await PATCH(request('PATCH', { label: "Mum's place" }, 'addr-1'), params());

    expect(response.status).toBe(200);
    expect(db.savedAddress.update).toHaveBeenCalledWith({
      where: { id: 'addr-1' },
      data: { label: "Mum's place", address: '12 Upu Road, Otukpo', isDefault: true },
    });
  });

  it('never lets a customer touch an address that is not theirs', async () => {
    db.savedAddress.findUnique.mockResolvedValue({ ...address, customerId: 'someone-else' });

    const patched = await PATCH(request('PATCH', { label: 'Hacked' }, 'addr-1'), params());
    const deleted = await DELETE(request('DELETE', undefined, 'addr-1'), params());

    expect(patched.status).toBe(404);
    expect(deleted.status).toBe(404);
    expect(db.savedAddress.update).not.toHaveBeenCalled();
    expect(db.savedAddress.delete).not.toHaveBeenCalled();
  });

  it('promotes another address when the default is deleted', async () => {
    db.savedAddress.findFirst.mockResolvedValue({ ...address, id: 'addr-2', isDefault: false });

    const response = await DELETE(request('DELETE', undefined, 'addr-1'), params());

    expect(response.status).toBe(200);
    expect(db.savedAddress.delete).toHaveBeenCalledWith({ where: { id: 'addr-1' } });
    expect(db.savedAddress.update).toHaveBeenCalledWith({
      where: { id: 'addr-2' },
      data: { isDefault: true },
    });
  });

  it('skips the duplicate check when the customer only renames', async () => {
    await PATCH(request('PATCH', { label: 'Base' }, 'addr-1'), params());

    expect(db.savedAddress.findFirst).not.toHaveBeenCalled();
  });

  it('lists the default first', async () => {
    await GET(request('GET'));

    expect(db.savedAddress.findMany).toHaveBeenCalledWith({
      where: { customerId: 'customer-1' },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
  });
});
