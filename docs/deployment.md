# Deployment Guide

This guide describes how to deploy the Shopify app backend and publish the Shopify app extensions.

## Prerequisites

- Node.js compatible with `package.json` engines.
- Shopify CLI installed locally or available through `npm run shopify`.
- Shopify Partner account owned by Bookurier or the deploying client.
- A public HTTPS hosting URL for the app backend.
- A production database.
- Bookurier credentials and account credentials for each additional enabled courier.

## Create the Client-Owned Shopify App

This repository might contain a development `client_id` from the original development app. Do not use that app for the client deployment unless ownership has been transferred.

The client should own their Shopify app:

1. Log in to the client's Shopify Partner Dashboard.
2. Create a new app, for example `Bookurier Courier`.
3. Copy the new app credentials:
   - Client ID
   - Client secret
4. In this repository, link the project to the new app:

```bash
npm run config:link
```

5. Select the client's Partner organization.
6. Select the newly created app.
7. Confirm that `shopify.app.toml` now contains the client's `client_id`, not the original development `client_id`.

After linking, set production environment variables with the client's app credentials:

```bash
SHOPIFY_API_KEY=<client app client id>
SHOPIFY_API_SECRET=<client app secret>
```

Before deploying, replace the placeholder URLs in `shopify.app.toml` with the production app URL:

```toml
application_url = "https://your-production-domain.example"

[auth]
redirect_urls = [ "https://your-production-domain.example/auth/callback" ]
```

The same URL must be used in `SHOPIFY_APP_URL`.

Commit the updated `shopify.app.toml` for the client-owned app branch/release.

## Environment Variables

Set these variables in the hosting environment:

```bash
SHOPIFY_API_KEY=
SHOPIFY_API_SECRET=
SHOPIFY_APP_URL=https://your-production-domain.example
SCOPES=read_orders,write_orders,read_locations,read_fulfillments,write_fulfillments,read_merchant_managed_fulfillment_orders,write_merchant_managed_fulfillment_orders
DATABASE_URL=
SESSION_SECRET=
PICKUP_POINTS_SECRET=
```

`PICKUP_POINTS_SECRET` is optional but recommended. When set, the checkout extension includes it when requesting SameDay lockers and the backend rejects unsigned locker requests.

## Protected Customer Data Access

The courier app reads Shopify orders and writes fulfillment tracking. Shopify treats order, shipping and customer fields as protected customer data. Configure this before testing or deploying order automation.

In the Shopify Partner Dashboard for the client-owned app:

1. Open `API access requests`.
2. Open `Protected customer data access`.
3. Select reasons such as `Store management` and `App functionality`.
4. Select the protected fields required for AWB generation and tracking write-back: `Name`, `Email`, `Phone` and `Address`.
5. Save the request. Development stores can use the selected data after saving; public App Store distribution requires Shopify review.
6. Reauthorize the app after changing scopes or protected customer data access. `read_locations` is required to verify that tracking is written only to merchant-managed fulfillment locations.

Without this step, order sync or AWB actions can fail with errors like:

```text
Shopify denied order access. Reauthorize the app after confirming read_orders/write_orders scopes and Protected Customer Data.
```

## Build

```bash
npm install
npm run typecheck
npm run lint
npm run build
shopify app build
```

## Database

Run Prisma migrations before starting the production server:

```bash
npx prisma generate
npx prisma migrate deploy
```

The default Shopify scaffold uses SQLite for development. For production, configure `DATABASE_URL` for the selected production database and adjust `prisma/schema.prisma` if needed.

## Shopify App Configuration

1. In the Shopify Partner Dashboard, open the client-owned Bookurier app created above.
2. Confirm the App URL matches `SHOPIFY_APP_URL` and `shopify.app.toml` `application_url`.
3. Set redirect URL to:

```text
https://your-production-domain.example/auth/callback
```

4. Confirm scopes match `shopify.app.toml`.
5. Confirm the webhooks are configured:
   - `app/uninstalled`
   - `app/scopes_update`
   - `orders/create`
   - `orders/paid`
   - `orders/updated`
   - privacy compliance webhooks
6. Confirm Protected Customer Data access is configured for order and customer fields. Development stores need the data use saved in the Partner Dashboard; public distribution also needs Shopify review before production order automation is used broadly.

## Publish Shopify Extensions

After the backend is deployed and `SHOPIFY_APP_URL` points to production:

```bash
shopify app deploy --allow-updates --allow-deletes
```

The app currently includes the checkout UI extension:

```text
extensions/bookurier-locker-selector
```

Run `shopify app deploy` only after `npm run config:link` points to the client's app. Otherwise the extension will be published to the wrong Shopify app.

## Production Start

For a Node host:

```bash
npm run start
```

For Docker, use the included `Dockerfile` and run migrations before serving traffic.

## Post-Deploy Checklist

- Install or reauthorize the app on the target store.
- Open the app once so it can sync the public app URL metafield used by the checkout extension.
- Configure Bookurier credentials.
- Configure SameDay credentials if SameDay Locker is used.
- Sync SameDay pickup points and lockers.
- Create Shopify shipping rates named to match the configured mappings.
- For SameDay Locker, enable checkout extension access on the Shopify Plus / eligible store and activate the extension in checkout customization.
- Place a test order and verify AWB generation plus fulfillment tracking write-back.
