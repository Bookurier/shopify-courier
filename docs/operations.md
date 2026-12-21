# Operations Guide

## Routine actions

- Sync Sameday pickup points after account or pickup configuration changes.
- Sync Sameday lockers periodically.
- Inspect `Orders / AWB` for courier attempts and errors.
- Retry Shopify tracking separately when an AWB exists but fulfillment synchronization failed.

## Uncertain submissions

Timeouts and unrecognized creation responses do not permit automatic retry or fallback. Verify the shipment with the courier, then use the explicit confirmation actions in the order panel. Confirmation preserves stored request/response data and labels. Confirming absence permits a manual retry only, using the original courier list.

A preparation can be cancelled before submission. An `in_progress` submission cannot be reconciled in the UI: an operator must establish that its worker has stopped and verify the courier outcome before controlled recovery. Never reset its state merely because time has elapsed.

## Shopify access

Order automation requires the approved order/fulfillment/location scopes and Protected Customer Data access. Reauthorize the app after scope changes.

Mixed fulfillment ownership, partial shipments or incomplete fulfillment visibility can block tracking synchronization. The AWB remains stored; resolve the shipment in Shopify before retrying tracking.

## Updates

Back up the database, then apply Prisma migrations before serving the updated app:

```bash
npm run setup
```

Do not reset the database or reinstall the app to apply migrations. Existing settings, sessions and AWB records must be retained.

For local development, use `npm run dev`. Production diagnostics use the hosting logs and Shopify webhook delivery logs. Keep credentials and shipment data out of public logs and reports.
