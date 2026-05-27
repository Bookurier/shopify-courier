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
  const lockerId = await resolvePickupPointLockerId(shop, order);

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
  if (hasSamedayPickupPoint(order)) {
    return COURIER_SAMEDAY_LOCKER;
  }

  const shippingNames = getShippingLines(order)
    .flatMap((line) => [line.title, line.code, line.source])
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);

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

function hasSamedayPickupPoint(order: ShopifyOrderLike) {
  const shippingAddress = getShippingAddress(order);
  const values = [
    shippingAddress?.name,
    shippingAddress?.company,
    shippingAddress?.address1,
    shippingAddress?.address2,
    ...getShippingLines(order).flatMap((line) => [
      line.title,
      line.code,
      line.source,
    ]),
  ]
    .map((value) => String(value || "").trim().toLowerCase())
    .filter(Boolean);

  return values.some(
    (value) => value.includes("sameday") || value.includes("easybox"),
  );
}

async function resolvePickupPointLockerId(shop: string, order: ShopifyOrderLike) {
  const attributes = noteAttributesToRecord(order.note_attributes || []);
  const explicitLockerId = normalizeLockerId(
    attributes.bookurier_sameday_locker_id ||
      attributes.sameday_locker_id ||
      attributes.locker_id ||
      attributes["bookurier.locker_id"] ||
      "",
  );

  if (explicitLockerId) {
    const locker = await findActiveLocker(shop, explicitLockerId);
    if (locker) {
      return locker.lockerId;
    }
  }

  return findPickupPointLockerByAddress(shop, order);
}

async function findPickupPointLockerByAddress(shop: string, order: ShopifyOrderLike) {
  const shippingAddress = getShippingAddress(order);
  if (!shippingAddress) {
    return "";
  }

  const rows = await prisma.samedayLocker.findMany({
    where: {
      shop,
      isActive: true,
    },
    select: {
      lockerId: true,
      name: true,
      city: true,
      county: true,
      address: true,
      postalCode: true,
      latitude: true,
      longitude: true,
      boxesCount: true,
    },
    take: 5000,
  });

  const target = {
    name: normalizeSearch(shippingAddress.name || shippingAddress.company),
    address: normalizeAddress(shippingAddress.address1),
    city: normalizeSearch(shippingAddress.city),
    zip: normalizeSearch(shippingAddress.zip),
    latitude: numberOrNull(shippingAddress.latitude),
    longitude: numberOrNull(shippingAddress.longitude),
  };

  const scored = rows
    .map((locker) => ({
      lockerId: locker.lockerId,
      score:
        scoreText(target.name, normalizeSearch(locker.name), 35) +
        scoreText(target.address, normalizeAddress(locker.address), 45) +
        scoreText(target.city, normalizeSearch(locker.city), 15) +
        scoreText(target.zip, normalizeSearch(locker.postalCode), 25) +
        (locker.boxesCount > 0 ? 30 : -40) +
        scoreDistance(target, locker),
    }))
    .sort((left, right) => right.score - left.score);

  const match = scored[0];
  return match && match.score >= 65 ? match.lockerId : "";
}

function normalizeLockerId(value: string) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  const numeric = raw.match(/\d+/)?.[0];
  return numeric || raw.replace(/^sameday-locker-/i, "");
}

function getShippingAddress(order: ShopifyOrderLike) {
  return order.shipping_address || order.shippingAddress || null;
}

function getShippingLines(order: ShopifyOrderLike) {
  return order.shipping_lines || order.shippingLines?.nodes || [];
}

function scoreText(target: string, candidate: string, weight: number) {
  if (!target || !candidate) {
    return 0;
  }

  if (target === candidate) {
    return weight;
  }

  if (target.includes(candidate) || candidate.includes(target)) {
    return Math.floor(weight * 0.85);
  }

  const targetTokens = new Set(target.split(" ").filter(Boolean));
  const candidateTokens = new Set(candidate.split(" ").filter(Boolean));
  const overlap = Array.from(targetTokens).filter((token) => candidateTokens.has(token));

  if (overlap.length === 0) {
    return 0;
  }

  return Math.floor(weight * (overlap.length / Math.max(targetTokens.size, candidateTokens.size)));
}

function normalizeAddress(value: unknown) {
  return normalizeSearch(value)
    .replace(/\bstrada\b/g, "str")
    .replace(/\bstr\b/g, "str")
    .replace(/\bbulevardul\b/g, "bd")
    .replace(/\bbulevard\b/g, "bd")
    .replace(/\bnr\b/g, "")
    .replace(/\bnumarul\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeSearch(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function scoreDistance(
  target: { city: string; latitude: number | null; longitude: number | null },
  locker: {
    city: string | null;
    latitude: number | null;
    longitude: number | null;
  },
) {
  if (
    target.latitude === null ||
    target.longitude === null ||
    locker.latitude === null ||
    locker.longitude === null
  ) {
    return 0;
  }

  if (target.city && normalizeSearch(locker.city) !== target.city) {
    return 0;
  }

  const distance = distanceKm(
    target.latitude,
    target.longitude,
    locker.latitude,
    locker.longitude,
  );

  if (distance <= 0.5) {
    return 70;
  }

  if (distance <= 1) {
    return 55;
  }

  if (distance <= 2) {
    return 35;
  }

  return 0;
}

function distanceKm(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
) {
  const earthRadiusKm = 6371;
  const dLat = degreesToRadians(latitudeB - latitudeA);
  const dLon = degreesToRadians(longitudeB - longitudeA);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(degreesToRadians(latitudeA)) *
      Math.cos(degreesToRadians(latitudeB)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function degreesToRadians(value: number) {
  return (value * Math.PI) / 180;
}

function numberOrNull(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
