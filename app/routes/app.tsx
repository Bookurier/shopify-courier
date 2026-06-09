import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { authenticate } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  await syncAppUrlMetafield(admin, session.shop);

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function App() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider embedded apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Dashboard</s-link>
        <s-link href="/app/settings">Settings</s-link>
        <s-link href="/app/lockers">Lockers</s-link>
        <s-link href="/app/orders">Orders / AWB</s-link>
      </s-app-nav>
      <Outlet />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};

type AdminGraphql = {
  graphql: (query: string, options?: Record<string, unknown>) => Promise<Response>;
};

async function syncAppUrlMetafield(admin: AdminGraphql, shop: string) {
  // eslint-disable-next-line no-undef
  const appUrl = String(process.env.SHOPIFY_APP_URL || "").trim();
  if (!appUrl) {
    return;
  }

  const shopResponse = await admin.graphql(
    `#graphql
    query BookurierShopId {
      shop {
        id
      }
    }`,
  );
  const shopJson = await shopResponse.json();
  const shopId = shopJson.data?.shop?.id;

  if (!shopId) {
    return;
  }

  await admin.graphql(
    `#graphql
    mutation BookurierSetAppUrl($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors {
          field
          message
        }
      }
    }`,
    {
      variables: {
        metafields: buildBookurierShopMetafields(shopId, shop, appUrl),
      },
    },
  );
}

function buildBookurierShopMetafields(shopId: string, shop: string, appUrl: string) {
  const metafields = [
    {
      ownerId: shopId,
      key: "app_url",
      type: "single_line_text_field",
      value: appUrl,
    },
    {
      ownerId: shopId,
      key: "shop_domain",
      type: "single_line_text_field",
      value: shop,
    },
  ];
  // eslint-disable-next-line no-undef
  const pickupPointsSecret = String(process.env.PICKUP_POINTS_SECRET || "").trim();

  if (pickupPointsSecret) {
    metafields.push({
      ownerId: shopId,
      key: "pickup_points_secret",
      type: "single_line_text_field",
      value: pickupPointsSecret,
    });
  }

  return metafields;
}
