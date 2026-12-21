import {
  recordOrderValidation,
  resolveOrderId,
  validateOrderForAwb,
  type ShopifyOrderLike,
} from "./order.server";

export type AdminGraphql = {
  graphql: (
    query: string,
    options?: Record<string, unknown>,
  ) => Promise<Response>;
};

export async function syncRecentOrdersFromShopify(
  admin: AdminGraphql,
  shop: string,
  limit = 25,
) {
  const data = await adminGraphql<RecentOrdersResponse>(
    admin,
    `#graphql
    query BookurierRecentOrders($first: Int!) {
      orders(first: $first, sortKey: CREATED_AT, reverse: true) {
        nodes {
          ...BookurierOrderFields
        }
      }
    }

    fragment BookurierOrderFields on Order {
      id
      name
      displayFinancialStatus
      email
      phone
      note
      tags
      customAttributes {
        key
        value
      }
      cancelledAt
      currentTotalWeight
      currentTotalPriceSet { presentmentMoney { amount currencyCode } }
      refunds { id }
      totalPriceSet {
        shopMoney {
          amount
          currencyCode
        }
      }
      paymentGatewayNames
      shippingAddress {
        firstName
        lastName
        name
        company
        address1
        address2
        city
        province
        provinceCode
        zip
        country
        countryCodeV2
        phone
        latitude
        longitude
      }
      billingAddress {
        firstName
        lastName
        name
        company
        address1
        address2
        city
        province
        provinceCode
        zip
        country
        countryCodeV2
        phone
        latitude
        longitude
      }
      shippingLine {
        title
        code
        source
      }
      lineItems(first: 100) {
        nodes {
          quantity
          sku
          title
          variantTitle
        }
      }
    }`,
    { first: limit },
  );

  return syncOrders(shop, data.orders.nodes);
}

export async function syncOrderFromShopify(
  admin: AdminGraphql,
  shop: string,
  orderId: string,
) {
  const data = await adminGraphql<OrderResponse>(
    admin,
    `#graphql
    query BookurierOrder($id: ID!) {
      order(id: $id) {
        id
        name
        displayFinancialStatus
        email
        phone
        note
        tags
        customAttributes {
          key
          value
        }
        cancelledAt
        currentTotalWeight
        currentTotalPriceSet { presentmentMoney { amount currencyCode } }
        refunds { id }
        totalPriceSet {
          shopMoney {
            amount
            currencyCode
          }
        }
        paymentGatewayNames
        shippingAddress {
          firstName
          lastName
          name
          company
          address1
          address2
          city
          province
          provinceCode
          zip
          country
          countryCodeV2
          phone
          latitude
          longitude
        }
        billingAddress {
          firstName
          lastName
          name
          company
          address1
          address2
          city
          province
          provinceCode
          zip
          country
          countryCodeV2
          phone
          latitude
          longitude
        }
        shippingLine {
          title
          code
          source
        }
        lineItems(first: 100) {
          nodes {
            quantity
            sku
            title
            variantTitle
          }
        }
      }
    }`,
    { id: orderId },
  );

  if (!data.order) {
    throw new Error("Shopify order was not found.");
  }

  return syncOrders(shop, [data.order]);
}

export async function writeFulfillmentTracking(input: {
  admin: AdminGraphql;
  orderId: string;
  company: string;
  number: string;
  url?: string | null;
}) {
  if (!input.orderId.startsWith("gid://shopify/Order/")) {
    return { ok: false, reason: "Order id is not a Shopify GraphQL id." };
  }

  const fulfillmentOrders = await getFulfillmentOrders(
    input.admin,
    input.orderId,
  );
  const openOrders = fulfillmentOrders.filter(
    (order) => order.status !== "CLOSED" && order.status !== "CANCELLED",
  );
  const fulfillable = openOrders.length === 1 ? openOrders[0] : null;
  if (
    !fulfillable ||
    fulfillable.status !== "OPEN" ||
    fulfillable.assignedLocation?.location?.isFulfillmentService !== false ||
    !fulfillable.supportedActions?.some(
      (action) => action.action === "CREATE_FULFILLMENT",
    )
  ) {
    return {
      ok: false,
      reason:
        "Tracking requires one open merchant-managed fulfillment order with permission to create fulfillment.",
    };
  }

  const data = await adminGraphql<FulfillmentCreateResponse>(
    input.admin,
    `#graphql
    mutation BookurierFulfillmentCreate($fulfillment: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $fulfillment) {
        fulfillment {
          id
          status
        }
        userErrors {
          field
          message
        }
      }
    }`,
    {
      fulfillment: {
        lineItemsByFulfillmentOrder: [
          {
            fulfillmentOrderId: fulfillable.id,
          },
        ],
        notifyCustomer: false,
        trackingInfo: {
          company: input.company,
          number: input.number,
          url: input.url || null,
        },
      },
    },
  );

  const errors = data.fulfillmentCreate.userErrors || [];
  if (errors.length > 0) {
    throw new Error(errors.map((error) => error.message).join("; "));
  }

  return {
    ok: true,
    fulfillmentId: data.fulfillmentCreate.fulfillment?.id || "",
    status: data.fulfillmentCreate.fulfillment?.status || "",
  };
}

async function syncOrders(shop: string, orders: GraphqlOrder[]) {
  const results = [];

  for (const order of orders) {
    const normalized = normalizeGraphqlOrder(order);
    const validation = await validateOrderForAwb(shop, normalized);
    const record = await recordOrderValidation(shop, normalized, validation);
    results.push({
      orderId: resolveOrderId(normalized),
      orderName: normalized.name || "",
      courier: validation.courier,
      missingLocker: validation.missingLocker,
      reason: validation.reason || "",
      recorded: Boolean(record),
    });
  }

  return results;
}

async function getFulfillmentOrders(admin: AdminGraphql, orderId: string) {
  const data = await adminGraphql<FulfillmentOrdersResponse>(
    admin,
    `#graphql
    query BookurierFulfillmentOrders($id: ID!) {
      order(id: $id) {
        fulfillmentOrders(first: 50) {
          nodes {
            id
            status
            requestStatus
            supportedActions { action }
            assignedLocation { location { isFulfillmentService } }
          }
        }
      }
    }`,
    { id: orderId },
  );

  return data.order?.fulfillmentOrders.nodes || [];
}

async function adminGraphql<T>(
  admin: AdminGraphql,
  query: string,
  variables: Record<string, unknown> = {},
) {
  const response = await admin.graphql(query, { variables });
  const json = await response.json();

  if (Array.isArray(json.errors) && json.errors.length > 0) {
    throw new Error(
      json.errors
        .map(
          (error: { message?: string }) =>
            error.message || "Shopify GraphQL error.",
        )
        .join("; "),
    );
  }

  return json.data as T;
}

export function normalizeGraphqlOrder(order: GraphqlOrder): ShopifyOrderLike & {
  email?: string;
  phone?: string;
  total_price?: string;
  cancelled_at?: string | null;
  total_weight?: number;
  refunds?: unknown[];
  current_total_price_set?: {
    presentment_money?: { amount?: string; currency_code?: string };
  };
  currency?: string;
  payment_gateway_names?: string[];
  billing_address?: ShopifyOrderLike["shipping_address"];
  line_items?: Array<{ quantity?: number }>;
} {
  return {
    id: order.id,
    admin_graphql_api_id: order.id,
    name: order.name,
    financial_status: String(order.displayFinancialStatus || "").toLowerCase(),
    displayFinancialStatus: order.displayFinancialStatus || "",
    email: order.email || "",
    phone: order.phone || "",
    cancelled_at: order.cancelledAt,
    total_weight:
      order.currentTotalWeight == null
        ? undefined
        : Number(order.currentTotalWeight),
    refunds: order.refunds || [],
    current_total_price_set: order.currentTotalPriceSet
      ? {
          presentment_money: {
            amount: order.currentTotalPriceSet.presentmentMoney?.amount,
            currency_code:
              order.currentTotalPriceSet.presentmentMoney?.currencyCode,
          },
        }
      : undefined,
    total_price: order.totalPriceSet?.shopMoney?.amount || "0",
    currency: String(order.totalPriceSet?.shopMoney?.currencyCode || ""),
    payment_gateway_names: order.paymentGatewayNames || [],
    note_attributes: (order.customAttributes || []).map((attribute) => ({
      name: attribute.key,
      value: attribute.value,
    })),
    shipping_lines: order.shippingLine ? [order.shippingLine] : [],
    shipping_address: normalizeAddress(order.shippingAddress) || undefined,
    billing_address: normalizeAddress(order.billingAddress) || undefined,
    line_items: (order.lineItems?.nodes || []).map((lineItem) => ({
      quantity: Number(lineItem.quantity || 1),
    })),
    tags: (order.tags || []).join(","),
  };
}

function normalizeAddress(address: GraphqlAddress | null | undefined) {
  if (!address) {
    return null;
  }

  return {
    first_name: address.firstName || "",
    last_name: address.lastName || "",
    name: address.name || "",
    company: address.company || "",
    address1: address.address1 || "",
    address2: address.address2 || "",
    city: address.city || "",
    province: address.province || "",
    province_code: address.provinceCode || "",
    zip: address.zip || "",
    country: address.country || "",
    country_code: address.countryCodeV2 || "",
    phone: address.phone || "",
    latitude: address.latitude ?? null,
    longitude: address.longitude ?? null,
  };
}

type RecentOrdersResponse = {
  orders: { nodes: GraphqlOrder[] };
};

type OrderResponse = {
  order: GraphqlOrder | null;
};

type FulfillmentOrdersResponse = {
  order: {
    fulfillmentOrders: {
      nodes: Array<{
        id: string;
        status: string;
        requestStatus: string;
        supportedActions?: Array<{ action: string }>;
        assignedLocation?: {
          location?: { isFulfillmentService: boolean } | null;
        };
      }>;
    };
  } | null;
};

type FulfillmentCreateResponse = {
  fulfillmentCreate: {
    fulfillment: { id: string; status: string } | null;
    userErrors: Array<{ field?: string[]; message: string }>;
  };
};

type GraphqlOrder = {
  id: string;
  name?: string;
  displayFinancialStatus?: string | null;
  email?: string | null;
  phone?: string | null;
  note?: string | null;
  tags?: string[];
  customAttributes?: Array<{ key: string; value: string }>;
  cancelledAt?: string | null;
  currentTotalWeight?: string | number;
  refunds?: Array<{ id: string }>;
  currentTotalPriceSet?: {
    presentmentMoney?: { amount?: string; currencyCode?: string };
  };
  totalPriceSet?: { shopMoney?: { amount?: string; currencyCode?: string } };
  paymentGatewayNames?: string[];
  shippingAddress?: GraphqlAddress | null;
  billingAddress?: GraphqlAddress | null;
  shippingLine?: { title?: string; code?: string; source?: string } | null;
  lineItems?: {
    nodes: Array<{
      quantity?: number;
      sku?: string | null;
      title?: string;
      variantTitle?: string | null;
    }>;
  };
};

type GraphqlAddress = {
  firstName?: string | null;
  lastName?: string | null;
  name?: string | null;
  company?: string | null;
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
  province?: string | null;
  provinceCode?: string | null;
  zip?: string | null;
  country?: string | null;
  countryCodeV2?: string | null;
  phone?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};
