# Merchant Setup Guide

This guide is for the store owner or operator after the app has been installed.

## 1. Open the App

In Shopify Admin, open:

```text
Apps -> bookurier-courier
```

The app opens on the dashboard, where the merchant can see configuration status, synced lockers and AWB records.

![Bookurier app dashboard](assets/dashboard-page.png)

## 2. Configure Bookurier

Go to `Settings` and configure:

- Enable Bookurier
- API username
- API password
- Tracking API key
- Default pickup point
- Default service

Save settings.

Example settings screen:

![Courier settings](assets/settings-page.png)

When preparing public documentation, redact or replace API usernames, tracking API keys and pickup identifiers in this screenshot.

## 3. Configure SameDay Locker

SameDay Locker requires Shopify checkout extensibility access, normally Shopify Plus or another eligible store setup.

In `Settings`:

- Enable SameDay Locker
- Select environment
- API username
- API password
- Pickup point
- Package type
- Mark the checkout locker selector as available for this store

Then run:

- Sync SameDay pickup points
- Sync SameDay lockers

After locker sync, the `Lockers` page shows the synchronized SameDay lockers available to checkout.

![SameDay lockers](assets/locker-list-page.png)

## 4. Configure Shopify Shipping Rates

In Shopify Admin:

```text
Settings -> Shipping and delivery
```

Create shipping methods/rates whose names match the app mappings.

Recommended names:

- `Bookurier`
- `SameDay Locker`

In the app settings, the mapping fields are:

- Bookurier shipping method names
- SameDay Locker shipping method names

These fields accept comma-separated values.

## 5. Activate the Checkout Extension

For stores that support checkout UI extensions:

1. Go to Shopify checkout customization.
2. Add or activate the `Bookurier Locker Selector` extension.
3. Save the checkout customization.

The locker dropdown appears only when:

- the selected shipping method contains `sameday`;
- the delivery country is Romania;
- SameDay is enabled in the app;
- active SameDay lockers are synced.

At checkout, the customer selects the SameDay shipping method and then selects a locker from the app dropdown.

![SameDay locker checkout selector](assets/locker-checkout.png)

## 6. AWB Workflow

Go to:

```text
Apps -> bookurier-courier -> Orders / AWB
```

Available actions:

- Sync recent orders
- Generate AWB
- Refresh status
- Download PDF label

If auto AWB is enabled, the app attempts AWB generation when a supported order reaches a configured financial status, for example `paid`.

The `Orders / AWB` page shows synced Shopify orders, courier type, AWB status, tracking number and label actions.

![Orders and AWB page](assets/orders-awb-page.png)

After AWB generation, the app writes fulfillment tracking back to the Shopify order. The Shopify order page should show the courier tracking number in the fulfillment card.

![Shopify order with Bookurier tracking](assets/shopify-order-tracking.png)

## SameDay Locker Rules

SameDay AWB generation requires a selected locker. If an order uses SameDay Locker but has no locker attribute, the app marks the AWB record as an error and does not generate AWB.

## Troubleshooting

- No SameDay dropdown: confirm Shopify Plus / checkout extension access, extension activation, Romania delivery address, SameDay enabled, lockers synced and app URL configured.
- No lockers in dropdown: run SameDay locker sync and confirm the delivery address is in Romania.
- AWB not generated: check `Orders / AWB` for the error message and confirm the shipping method mapping.
- Order sync or AWB action says Shopify denied order access: confirm `read_orders`/`write_orders` scopes, Protected Customer Data access for `Name`, `Email`, `Phone` and `Address`, then reauthorize the app.
- Tracking not written back: confirm fulfillment scopes are approved and the order has an open fulfillment order.
