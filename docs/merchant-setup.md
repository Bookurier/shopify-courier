# Merchant Setup Guide

Open `Apps → bookurier-courier → Settings`.

The dashboard shows the configuration status of each courier.

![Courier dashboard](assets/dashboard-page.png)

## Configure couriers

Enable the couriers you use and enter your own account details:

- **Bookurier:** API username/password, tracking key, pickup point and service.
- **Sameday:** username/password, environment and pickup point. Sync pickup points before selecting one. Address delivery and Locker have separate enable switches and share credentials.
- **DPD:** API username/password. The sender comes from the DPD account.
- **FAN Courier:** username/password, client ID and default parcel dimensions in centimetres. The sender comes from the account.
- **GLS:** username/password, client number, environment and pickup address/contact details.
- **Dragon Star Curier:** API key created in myDSC, optional sender branch ID and COD payment type. The key must permit requests from the app's hosting server or integrator.

Save settings. Leaving a saved password or API key blank keeps its current value.

![Courier settings](assets/settings-page.png)

Domestic COD requires an amount in RON. The payment method determines COD; the configured financial statuses control automatic generation. A COD order marked paid still includes COD when `paid` is an eligible status. Prepaid orders are sent without COD. Include `pending` if generation should also run while payment is pending.

## Shipping methods and rules

In Shopify `Settings → Shipping and delivery`, configure your shipping rates. Match their names in the app's `Automation and mapping` fields:

- `Bookurier shipping method names` identifies address delivery. It can contain your generic delivery method name; existing mappings continue to work.
- `SameDay Locker shipping method names` identifies locker delivery separately.

In `Courier rules`, choose the default courier list and any county/locality rules. Lists are tried in the displayed order. A locality rule takes priority over its county rule; otherwise the default list applies. Rules use the Romanian delivery address.

![Courier rules](assets/courier-rules.png)

A backup courier is tried only after a supported, definite service or limit refusal. Invalid data or missing configuration stops generation. An uncertain result requires verification. Locker orders stay with their selected locker network.

## Sameday Locker

For an eligible store, set `Checkout locker selector` to `Eligible checkout / Shopify Plus` in the app settings. Enable Locker, save, sync lockers and activate `Bookurier Locker Selector` in the Shopify checkout editor. This requires an eligible store with checkout UI extension access. The current selector recognizes shipping method names containing `sameday` and Romanian delivery addresses.

The buyer must select a locker. Orders without a valid selection cannot generate a locker AWB. Address delivery does not require the checkout extension.

![SameDay lockers](assets/locker-list-page.png)

![SameDay locker checkout selector](assets/locker-checkout.png)

## Orders and AWBs

Use `Orders / AWB` to sync orders, generate an AWB, refresh status and download its PDF. Enable automatic generation and select eligible financial statuses in settings if needed.

The panel shows each courier attempt and its error. Once an AWB exists, it stays attached to its original courier even if you change the rules.

![Orders and AWB page](assets/orders-awb-page.png)

If Shopify tracking synchronization fails, use `Retry Shopify tracking`; this does not create another AWB. Tracking requires the complete shipment to belong to a supported merchant-managed fulfillment order.

![Shopify order with courier tracking](assets/shopify-order-tracking.png)

For an uncertain result, check with the courier first. Confirm the existing AWB number, or confirm that no AWB was created before manually retrying. Do not confirm absence merely because the request timed out. A submission still in progress cannot be unlocked this way; contact the app operator if it remains stuck.
