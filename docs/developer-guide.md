# Developer Guide

## Stack

- Shopify React Router app
- TypeScript backend/routes
- Prisma database
- Shopify Admin GraphQL API
- Shopify Checkout UI Extension for SameDay locker selection

## Important Paths

- `app/routes/app.settings.tsx` - courier settings and sync actions
- `app/routes/app.orders.tsx` - AWB panel
- `app/routes/api.pickup-points.tsx` - SameDay locker JSON endpoint used by checkout
- `app/services/awb.server.ts` - AWB orchestration
- `app/services/couriers/` - provider factory, clients and request/response contracts
- `app/services/awb/repository.server.ts` - durable claims, attempts and reconciliation
- `app/lib/courier-routing.ts` - ordered destination rules
- `app/services/bookurier.server.ts` - Bookurier API client
- `app/services/sameday.server.ts` - SameDay API client
- `app/services/order.server.ts` - order courier detection and validation
- `app/services/shopify-admin.server.ts` - Shopify order sync and fulfillment write-back
- `extensions/bookurier-locker-selector` - Checkout UI Extension

## Local Development

```bash
npm install
npm run dev
```

When using a stable tunnel, set the app URL consistently and make sure `SHOPIFY_APP_URL` matches the public URL used by checkout.

## Tests and Checks

```bash
npm run typecheck
npm run lint
npm run build
shopify app build
```

## Data Model

Main Prisma models:

- `Session` - Shopify sessions
- `ShopSettings` - per-shop courier configuration
- `SamedayPickupPoint` - SameDay merchant pickup points
- `SamedayLocker` - synced SameDay lockers
- `CourierAwb` - local AWB record, saved courier plan, payloads and creation state
- `CourierAwbAttempt` - submission attempts and reconciliation audit
- `WebhookReceipt` - webhook idempotency/audit records

## Order Detection

Address-delivery orders are detected by matching Shopify shipping line title/code/source against `bookurierShippingNames`. The destination rules select an ordered provider list; the selected plan is persisted for retries.

SameDay Locker orders are detected by matching shipping line title/code/source against `samedayShippingNames`. The selected locker is read from the checkout/order attribute:

```text
sameday_locker_id
```

## Checkout Extension Contract

The checkout extension:

1. Detects selected shipping method title containing `sameday`.
2. Reads `app_url` and optional `pickup_points_secret` from app metafields.
3. Calls `/api/pickup-points`.
4. Shows a locker dropdown.
5. Writes checkout attributes:
   - `sameday_locker_id`
   - `sameday_locker_name`
   - `sameday_locker_address`
6. Blocks checkout progress when SameDay is selected and no locker was chosen, if Shopify grants `block_progress`.

## Known Shopify Constraints

- Checkout UI extensions on information/shipping/payment steps require Shopify Plus or checkout extensibility eligible stores.
- Public app installs on non-Plus stores can still use address delivery and AWB generation.
- Order automation requires the configured order scopes and Shopify Protected Customer Data approval.

## Deployment Notes

For a client deployment, first connect the repository to the client's Shopify app:

```bash
npm run config:link
```

This updates `shopify.app.toml` with the client's app `client_id`.

Deploy the backend first, then publish Shopify app extensions with:

```bash
shopify app deploy --allow-updates --allow-deletes
```

The backend writes shop-level app URL metafields when the embedded app is opened. If the app URL changes, open the app again after deploy.
