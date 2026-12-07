# Branch structure

`main` is assembled from named, single-concern branches. Each one is merged with
`--no-ff`, so every concern has a visible review boundary in `main`'s history and
can be reverted as a unit.

| Merge order | Branch | Contents | Base |
|---|---|---|---|
| 1 | `fix/payments-and-security` | 7 commits — checkout reference integrity, rate limiting, bank list, private NIN uploads, build/PDF fix | `897b145` |
| 2 | `feat/customer-portal` | 33 commits — mobile nav, dashboard, orders, order progress, profile | `fix/payments-and-security` |
| 3 | `fix/partner-order-response` | Partner accept/decline + response window | `feat/customer-portal` |
| 4 | `feat/cancellation-requests` | Customer cancel/refund request + admin Requests queue | `fix/partner-order-response` |
| 5 | `feat/payout-notifications` | Payout receipts, failure notices, admin pay hook | `feat/cancellation-requests` |
| 6 | `feat/live-refresh` | `useLiveRefresh` + `LiveBadge` across the four order lists | `feat/payout-notifications` |
| 7 | `feat/saved-addresses` | Saved address chips at checkout | `feat/live-refresh` |
| 8 | `feat/partner-portal` | 6 commits — shop availability, home sections, Payouts card, mobile layout | `feat/saved-addresses` |
| 9 | `fix/partner-order-lifecycle` | 4 commits — response-window expiry sweep, decline reasons, routing notices, admin Pay button | `feat/partner-portal` |

`backup/pre-split` holds the pre-restructure tip (`4480c44`) for comparison.

## Verification

- Final tree equals the pre-split tree exactly (`ddf076b2d748`), so content did not change.
- Every commit in the five split commits type-checks and passes all 374 tests independently.
- Every commit on `fix/partner-order-lifecycle` type-checks on its own; the suite is 407 tests.
- 270 commits, all authored and committed by `cyber-gentle <info.abdavid@gmail.com>`, no trailers.
- `tsc --noEmit` clean and 374/374 tests pass on `main`.

## Pushing

History was rewritten, so the first push must be:

    git push --force-with-lease origin main
    git push origin fix/payments-and-security feat/customer-portal \
        fix/partner-order-response feat/cancellation-requests \
        feat/payout-notifications feat/live-refresh feat/saved-addresses \
        feat/partner-portal fix/partner-order-lifecycle

Anyone with an existing clone has to re-clone rather than pull.
