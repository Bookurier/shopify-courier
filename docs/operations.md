# Operations Guide

## Routine Tasks

### Sync SameDay Pickup Points

Use when SameDay credentials or merchant pickup point configuration changes.

```text
Settings -> Sync SameDay pickup points
```

### Sync SameDay Lockers

Use periodically or when checkout locker availability looks stale.

```text
Settings -> Sync SameDay lockers
```

## AWB Panel

```text
Orders / AWB
```

Supported actions:

- sync recent Shopify orders;
- generate AWB manually;
- refresh AWB status;
- download AWB PDF label.

## Auto AWB

Auto AWB is controlled from:

```text
Settings -> Automation and mapping
```

The app checks configured financial status names, for example:

```text
paid
```

SameDay AWB is never generated automatically unless a locker id is present and active.

## Error Handling

Common errors:

- `Shipping method does not match...` - update shipping method mappings.
- `No SameDay locker selected...` - buyer selected SameDay but no locker attribute was stored.
- `Selected SameDay locker is no longer active` - sync lockers and retry.
- `Order payload is missing` - sync recent orders and retry.
- fulfillment write-back error - confirm fulfillment scopes and open fulfillment order.

## Reauthorization

Reauthorize after scope changes:

1. Stop local dev server if needed.
2. Run `npm run dev`.
3. Open the app preview/install link.
4. Approve the new scopes.

For production, use the install link from the Partner Dashboard or the App Store install flow.

## Logs

During local development:

```bash
npm run dev
```

For Shopify extension/app logs:

```bash
shopify app logs
```

For production, use the hosting provider logs plus Shopify webhook delivery logs in the Partner Dashboard.
