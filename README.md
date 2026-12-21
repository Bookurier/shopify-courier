# Bookurier Courier for Shopify

Shopify courier app for Bookurier, Sameday, DPD, FAN Courier, GLS and Dragon Star Curier, with separate Sameday Locker delivery.

The app is a Shopify React Router application with:

- embedded Shopify admin pages for configuration, locker sync and AWB operations;
- courier rules by delivery county/locality, ordered backups and attempt history;
- AWB creation, tracking lookup and PDF label download;
- SameDay locker sync, checkout locker selector and AWB creation;
- Shopify order webhooks and fulfillment tracking write-back.

SameDay locker selection is implemented through a Checkout UI Extension. It is intended for Shopify Plus / checkout extensibility eligible stores. Stores without checkout UI extension access can still use address delivery and AWB generation.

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
- Account credentials for each additional enabled courier

## Client Handover Note

The client should create and own their own Shopify app in their Partner Dashboard. After that, link this repository to the client's app:

```bash
npm run config:link
```

Do not deploy using the original development app unless that app has intentionally been transferred to the client.
