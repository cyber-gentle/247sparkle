import { describe, expect, it } from 'vitest';
import { addressArea } from '@/lib/address-area';

describe('addressArea', () => {
  it.each([
    ['12 Upu Road, Otukpo', 'Upu Road, Otukpo'],
    ['12 Ochacho Avenue, Flat 3B, Otukpo, Benue State', 'Ochacho Avenue, Otukpo, Benue State'],
    ['No. 45B GRA, Otukpo', 'GRA, Otukpo'],
    ['Ogiri Oko Road, call 08031234567', 'Ogiri Oko Road, call'],
    ['12', 'Otukpo'],
    ['', 'Otukpo'],
    [null, 'Otukpo'],
  ])('%s becomes %s', (address, area) => {
    expect(addressArea(address)).toBe(area);
  });
});
