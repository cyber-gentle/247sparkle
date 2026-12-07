import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ pathname: '/customer/dashboard' }));
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }));
import NewOrderButton from '@/components/portal/NewOrderButton';

describe('customer floating new order shortcut', () => {
  beforeEach(() => {
    navigation.pathname = '/customer/dashboard';
  });

  it('links to the new order form with an accessible label', () => {
    const markup = renderToStaticMarkup(<NewOrderButton />);
    expect(markup).toContain('href="/customer/new-order"');
    expect(markup).toContain('aria-label="Create a new order"');
    expect(markup).toContain('New order');
  });

  it('does not appear when already on the order form', () => {
    navigation.pathname = '/customer/new-order';
    expect(renderToStaticMarkup(<NewOrderButton />)).toBe('');
  });
});
