import prisma from "../db.server";
import type { ShopSettings } from "@prisma/client";
import {
  COURIER_BOOKURIER,
  COURIER_SAMEDAY_LOCKER,
  PANEL_STATUS_ERROR,
  PANEL_STATUS_GENERATED,
  PANEL_STATUS_PENDING,
} from "../lib/bookurier.constants";
import { findActiveLocker } from "./locker.server";
import { splitConfiguredNames } from "./settings.server";

export type ShopifyOrderLike = {
  id?: string | number;
  admin_graphql_api_id?: string;
  name?: string;
  financial_status?: string;
  displayFinancialStatus?: string;
  display_financial_status?: string;
  note_attributes?: Array<{ name?: string; value?: string }>;
  customAttributes?: Array<{ key?: string; value?: string | null }>;
  shipping_lines?: Array<{ title?: string; code?: string; source?: string }>;
  shippingLines?: { nodes?: Array<{ title?: string; code?: string; source?: string }> };
  shipping_address?: ShopifyAddressLike;
  shippingAddress?: ShopifyAddressLike;
  tags?: string;
};

type ShopifyAddressLike = {
    name?: string;
    company?: string;
    address1?: string;
    address2?: string;
    city?: string;
    province?: string;
    province_code?: string;
    zip?: string;
    country?: string;
    country_code?: string;
    countryCodeV2?: string;
    phone?: string;
    latitude?: number | null;
    longitude?: number | null;
};

export type OrderValidationResult = {
  courier: typeof COURIER_BOOKURIER | typeof COURIER_SAMEDAY_LOCKER | "unsupported";
  lockerId: string;
  missingLocker: boolean;
  reason?: string;
};

export async function validateOrderForAwb(shop: string, order: ShopifyOrderLike) {
  const settings = await prisma.shopSettings.findUnique({
    where: { shop },
  });

  if (!settings) {
    return {
      courier: "unsupported",
      lockerId: "",
      missingLocker: false,
      reason: "Shop settings are missing.",
    } satisfies OrderValidationResult;
  }

  const courier = decideCourier(order, settings);
  const lockerId = resolveLockerIdFromOrderAttributes(order);

  if (courier === "unsupported") {
    return {
      courier,
      lockerId: "",
      missingLocker: false,
      reason: "Shipping method does not match Bookurier or SameDay Locker mappings.",
    } satisfies OrderValidationResult;
  }

  if (courier !== COURIER_SAMEDAY_LOCKER) {
    return { courier, lockerId: "", missingLocker: false };
  }

  if (!lockerId) {
    return {
      courier,
      lockerId: "",
      missingLocker: true,
      reason: "SameDay Locker order is missing selected pickup point data.",
    };
  }

  const locker = await findActiveLocker(shop, lockerId);
  if (!locker) {
    return {
      courier,
      lockerId,
      missingLocker: true,
      reason: "Selected SameDay locker is inactive or missing.",
    };
  }

  return { courier, lockerId, missingLocker: false };
}

export async function recordOrderValidation(
  shop: string,
  order: ShopifyOrderLike,
  validation: OrderValidationResult,
) {
  const orderId = resolveOrderId(order);

  if (!orderId || validation.courier === "unsupported") {
    return null;
  }

  const existing = await prisma.courierAwb.findUnique({
    where: {
      shop_orderId: {
        shop,
        orderId,
      },
    },
  });
  const nextStatus = validation.missingLocker
    ? PANEL_STATUS_ERROR
    : PANEL_STATUS_PENDING;
  const nextErrorMessage = validation.missingLocker ? validation.reason : null;

  if (existing?.awbCode) {
    return prisma.courierAwb.update({
      where: {
        shop_orderId: {
          shop,
          orderId,
        },
      },
      data: {
        orderName: order.name,
        orderPayload: JSON.stringify(order),
      },
    });
  }

  if (existing?.panelStatus === PANEL_STATUS_GENERATED) {
    return existing;
  }

  return prisma.courierAwb.upsert({
    where: {
      shop_orderId: {
        shop,
        orderId,
      },
    },
    create: {
      shop,
      orderId,
      orderName: order.name,
      courier: validation.courier,
      lockerId: validation.lockerId || null,
      status: nextStatus,
      panelStatus: nextStatus,
      errorMessage: nextErrorMessage,
      orderPayload: JSON.stringify(order),
    },
    update: {
      orderName: order.name,
      courier: validation.courier,
      lockerId: validation.lockerId || null,
      status: nextStatus,
      panelStatus: nextStatus,
      errorMessage: nextErrorMessage,
      orderPayload: JSON.stringify(order),
    },
  });
}

export function noteAttributesToRecord(
  noteAttributes: Array<{ name?: string; value?: string }>,
) {
  return noteAttributes.reduce<Record<string, string>>((record, attribute) => {
    if (attribute.name) {
      record[attribute.name] = String(attribute.value || "");
    }

    return record;
  }, {});
}

export function resolveOrderId(order: ShopifyOrderLike) {
  return String(order.admin_graphql_api_id || order.id || "").trim();
}

export function shouldAutoGenerateAwb(
  settings: Pick<ShopSettings, "autoAwbEnabled" | "autoAwbStatusNames">,
  order: ShopifyOrderLike,
) {
  if (!settings.autoAwbEnabled) {
    return false;
  }

  const configuredStatuses = splitConfiguredNames(settings.autoAwbStatusNames);
  if (configuredStatuses.length === 0) {
    return false;
  }

  const orderStatus = getOrderFinancialStatus(order);
  return configuredStatuses.some((status) => status === orderStatus);
}

export function getOrderFinancialStatus(order: ShopifyOrderLike) {
  return String(
    order.financial_status ||
      order.displayFinancialStatus ||
      order.display_financial_status ||
      "",
  )
    .trim()
    .toLowerCase();
}

function decideCourier(
  order: ShopifyOrderLike,
  settings: {
    bookurierShippingNames: string | null;
    samedayShippingNames: string | null;
  },
): OrderValidationResult["courier"] {
  const shippingNames = getShippingLines(order)
    .flatMap((line) => [line.title, line.code, line.source])
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);

  // SameDay Locker is the more specific match, so it wins over Bookurier.
  const samedayNames = splitConfiguredNames(settings.samedayShippingNames);
  if (shippingNames.some((name) => samedayNames.some((configured) => name.includes(configured)))) {
    return COURIER_SAMEDAY_LOCKER;
  }

  const bookurierNames = splitConfiguredNames(settings.bookurierShippingNames);
  if (shippingNames.some((name) => bookurierNames.some((configured) => name.includes(configured)))) {
    return COURIER_BOOKURIER;
  }

  return "unsupported";
}

// Attribute keys written by the bookurier-locker-selector checkout UI extension.
const SAMEDAY_LOCKER_ATTRIBUTE_KEY = "sameday_locker_id";

function resolveLockerIdFromOrderAttributes(order: ShopifyOrderLike) {
  const attributes = [
    ...(order.note_attributes || []).map((attribute) => ({
      key: attribute?.name,
      value: attribute?.value,
    })),
    ...(order.customAttributes || []).map((attribute) => ({
      key: attribute?.key,
      value: attribute?.value,
    })),
  ];

  for (const attribute of attributes) {
    if (String(attribute.key || "").trim().toLowerCase() !== SAMEDAY_LOCKER_ATTRIBUTE_KEY) {
      continue;
    }

    const lockerId = normalizeLockerId(String(attribute.value || ""));
    if (lockerId) {
      return lockerId;
    }
  }

  return "";
}

function normalizeLockerId(value: string) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  const numeric = raw.match(/\d+/)?.[0];
  return numeric || raw.replace(/^sameday-locker-/i, "");
}

function getShippingLines(order: ShopifyOrderLike) {
  return order.shipping_lines || order.shippingLines?.nodes || [];
}
