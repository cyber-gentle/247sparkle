import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Regression: an order can reach IN_CLEANING before the shop tapped Accept
// (the rider hands the items over first). The dashboard used to show Accept
// only for PICKED_UP and Mark Ready only after acceptance, so the shop had no
// button at all for that order.
const source = readFileSync('src/app/partner/dashboard/page.tsx', 'utf8');

describe('partner dashboard order actions', () => {
  it('never gates Mark Ready on prior acceptance', () => {
    expect(source).not.toMatch(/canMarkReady\s*&&\s*(order|orderDetail)\.partnerAcceptedAt/);
    expect(source).not.toMatch(/order\.status === 'IN_CLEANING' && order\.partnerAcceptedAt/);
  });

  it('lets the shop answer an unanswered order that is already in cleaning', () => {
    const helper = /function needsShopAnswer[\s\S]*?\n}\n/.exec(source)?.[0] ?? '';
    expect(helper).toContain("'PICKED_UP'");
    expect(helper).toContain("'IN_CLEANING'");
    expect(helper).toContain('!order.partnerAcceptedAt');
    // Used for the list badge, the card actions and the detail actions.
    expect(source.match(/needsShopAnswer\(/g)?.length).toBeGreaterThanOrEqual(5);
  });
});
