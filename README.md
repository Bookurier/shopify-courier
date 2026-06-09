# Bookurier Courier for Shopify

Shopify courier app for Bookurier normal shipping and SameDay locker delivery.

The app is a Shopify React Router application with:

- embedded Shopify admin pages for configuration, locker sync and AWB operations;
- Bookurier AWB creation, tracking lookup and PDF label download;
- SameDay locker sync, checkout locker selector and AWB creation;
- Shopify order webhooks and fulfillment tracking write-back.

SameDay locker selection is implemented through a Checkout UI Extension. It is intended for Shopify Plus / checkout extensibility eligible stores. Stores without checkout UI extension access can still use Bookurier normal shipping and AWB generation.

## Documentation

- [Deployment guide](docs/deployment.md)
- [Merchant setup guide](docs/merchant-setup.md)
- [Developer guide](docs/developer-guide.md)
- [Operations guide](docs/operations.md)

## Local Development

```bash
npm install
npm run dev
```

The Shopify CLI starts the embedded app, GraphiQL and extension preview. Use the app preview link printed by the CLI to install and test the app on a development store.

## Verification

```bash
npm run typecheck
npm run lint
npm run build
shopify app build
```

## Required External Accounts

- Shopify Partner account
- Client-owned Shopify app configured in Partner Dashboard
- Hosted HTTPS app URL
- Database supported by Prisma
- Bookurier API credentials
- SameDay API credentials, only if SameDay Locker is enabled

## Client Handover Note

The client should create and own their own Shopify app in their Partner Dashboard. After that, link this repository to the client's app:

```bash
npm run config:link
```

Do not deploy using the original development app unless that app has intentionally been transferred to the client.
