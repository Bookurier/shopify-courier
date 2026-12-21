import { ROMANIAN_COUNTIES } from "../lib/courier-routing";
import type { SamedayLocker } from "@prisma/client";

export type ShopifyOrderPayload = {
  id?: string | number;
  admin_graphql_api_id?: string;
  name?: string;
  email?: string;
  phone?: string;
  total_price?: string | number;
  currency?: string;
  financial_status?: string;
  cancelled_at?: string | null;
  cancelledAt?: string | null;
  total_weight?: number;
  current_total_price_set?: MoneySet;
  total_price_set?: MoneySet;
  refunds?: unknown[];
  payment_gateway_names?: string[];
  shipping_address?: ShopifyAddress | null;
  billing_address?: ShopifyAddress | null;
  customer?: {
    first_name?: string;
    last_name?: string;
    email?: string;
    phone?: string;
  } | null;
  line_items?: Array<{
    grams?: number;
    quantity?: number;
  }>;
};

type MoneySet = {
  presentment_money?: { amount?: string | number; currency_code?: string };
};

export type ShopifyAddress = {
  company?: string;
  first_name?: string;
  last_name?: string;
  name?: string;
  phone?: string;
  address1?: string;
  address2?: string;
  city?: string;
  province?: string;
  province_code?: string;
  zip?: string;
  country?: string;
  country_code?: string;
};

export function buildBookurierPayload(
  order: ShopifyOrderPayload,
  settings: {
    bookurierPickupPoint: string | null;
    bookurierDefaultService: string;
  },
) {
  const pickupPoint = Number(settings.bookurierPickupPoint || 0);
  if (pickupPoint <= 0) {
    throw new Error("Bookurier default pickup point is missing.");
  }

  const address = order.shipping_address;
  if (!address) {
    throw new Error("Delivery address is missing.");
  }

  const phone = resolvePhone(order, address);
  if (!phone) {
    throw new Error("Recipient phone is missing.");
  }

  const city = String(address.city || "").trim();
  if (!city) {
    throw new Error("Delivery city is missing.");
  }

  const streetInput = String(address.address1 || "").trim();
  if (!streetInput) {
    throw new Error("Delivery street is missing.");
  }

  const splitAddress = resolveAddress(
    streetInput,
    String(address.address2 || ""),
  );
  const orderId = resolveReadableOrderId(order);

  return {
    pickup_point: String(pickupPoint),
    unq: `SHOPIFY-${orderId}-${timestamp()}`,
    recv: resolveRecipientName(order, address),
    phone,
    email: String(order.email || order.customer?.email || ""),
    country: String(address.country || "Romania") || "Romania",
    city,
    zip: String(address.zip || ""),
    district: String(address.province || address.city || ""),
    street: splitAddress.street,
    no: splitAddress.number,
    service: settings.bookurierDefaultService || "9",
    packs: "1",
    weight: formatNumber(resolveOrderWeightKg(order)),
    rbs_val: formatNumber(resolveCodValue(order)),
    insurance_val: "0",
    ret_doc: "0",
    weekend: "0",
    unpack: "0",
    exchange_pack: "0",
    confirmation: "0",
    notes: `Order ${order.name || orderId}`,
    ref1: `SHOPIFY-${orderId}`,
    ref2: String(orderId),
  };
}

export function buildSamedayPayload(
  order: ShopifyOrderPayload,
  settings: {
    samedayPickupPoint: string | null;
    samedayPackageType: string;
  },
  locker: SamedayLocker,
  serviceId: number,
) {
  const pickupPoint = Number(settings.samedayPickupPoint || 0);
  if (pickupPoint <= 0) {
    throw new Error("SameDay pickup point is missing.");
  }

  const phone = resolvePhone(order, order.shipping_address || undefined);
  if (!phone) {
    throw new Error("Recipient phone is missing.");
  }

  const packageType = [0, 1, 2].includes(Number(settings.samedayPackageType))
    ? Number(settings.samedayPackageType)
    : 0;
  const orderId = resolveReadableOrderId(order);
  const weight = resolveOrderWeightKg(order);

  return {
    pickupPoint,
    packageType,
    packageNumber: 1,
    packageWeight: weight,
    service: serviceId,
    awbPayment: 1,
    cashOnDelivery: resolveCodValue(order),
    cashOnDeliveryReturns: 0,
    insuredValue: 0,
    thirdPartyPickup: 0,
    lockerLastMile: Number(locker.lockerId),
    awbRecipient: {
      name: resolveRecipientName(order, order.shipping_address || undefined),
      phoneNumber: phone,
      personType: 0,
      postalCode: locker.postalCode || "",
      cityString: locker.city || "",
      countyString: locker.county || "",
      address: locker.address || "",
      email: String(order.email || order.customer?.email || ""),
    },
    observation: `Order ${order.name || orderId}`,
    clientInternalReference: `SHOPIFY-${orderId}-${timestamp()}`,
    parcels: [{ weight }],
  };
}

export function resolveReadableOrderId(order: ShopifyOrderPayload) {
  return (
    String(order.id || order.admin_graphql_api_id || order.name || "").replace(
      /\D+/g,
      "",
    ) || "0"
  );
}

function resolveRecipientName(
  order: ShopifyOrderPayload,
  address?: ShopifyAddress | null,
) {
  const addressName = String(
    address?.name || `${address?.first_name || ""} ${address?.last_name || ""}`,
  ).trim();
  const customerName = String(
    `${order.customer?.first_name || ""} ${order.customer?.last_name || ""}`,
  ).trim();

  return addressName || customerName || "Client";
}

function resolvePhone(
  order: ShopifyOrderPayload,
  address?: ShopifyAddress | null,
) {
  const phone = String(
    address?.phone ||
      order.phone ||
      order.customer?.phone ||
      order.billing_address?.phone ||
      "",
  )
    .trim()
    .replace(/[^0-9+]/g, "");

  return phone;
}

function resolveAddress(address1: string, address2: string) {
  let street = address1;
  let number = address2.trim();
  const match = address1.match(/^(.*?)[,\s]+([0-9]+[A-Za-z0-9/-]*)$/u);

  if (!number && match) {
    street = match[1].trim();
    number = match[2].trim();
  }

  return { street, number };
}

export function resolveOrderWeightKg(order: ShopifyOrderPayload) {
  if (order.total_weight != null) {
    const grams = Number(order.total_weight);
    if (!Number.isFinite(grams) || grams < 0)
      throw new Error("Order weight is invalid.");
    return Math.max(grams / 1000, 0.1);
  }
  const grams = (order.line_items || []).reduce((total, line) => {
    const weight = Number(line.grams ?? 0);
    const quantity = Number(line.quantity ?? 1);
    if (
      !Number.isFinite(weight) ||
      weight < 0 ||
      !Number.isFinite(quantity) ||
      quantity < 0
    ) {
      throw new Error("Order weight or quantity is invalid.");
    }
    return total + weight * quantity;
  }, 0);

  if (!Number.isFinite(grams)) throw new Error("Order weight is invalid.");
  return Math.max(grams / 1000, 0.1);
}

export function assertOrderCanShip(order: ShopifyOrderPayload) {
  if (order.cancelled_at || order.cancelledAt)
    throw new Error(
      "Cancelled orders cannot receive an AWB. Verify payment and order status.",
    );
}

export function resolveCodValue(order: ShopifyOrderPayload) {
  assertOrderCanShip(order);
  const cod = (order.payment_gateway_names || []).some((gateway) =>
    /\b(cod|cash[ _-]*on[ _-]*delivery|ramburs)\b/i.test(gateway.trim()),
  );
  if (!cod) return 0;
  // A manually marked-paid COD order is indistinguishable from a collected payment.
  // Never infer that its original total is still owed to the courier.
  if (
    order.cancelled_at ||
    order.refunds?.length ||
    String(order.financial_status || "").toLowerCase() !== "pending"
  ) {
    throw new Error(
      "COD collection requires an unpaid pending order without refunds. Verify payment before creating the AWB.",
    );
  }
  const money = (order.current_total_price_set || order.total_price_set)
    ?.presentment_money;
  const amount = money ? money.amount : order.total_price;
  const currency = String(
    money ? money.currency_code || "" : order.currency || "",
  ).toUpperCase();
  if (currency !== "RON")
    throw new Error("COD requires an order amount in RON.");
  if (amount === undefined || amount === null || String(amount).trim() === "")
    throw new Error("COD amount is missing.");
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0)
    throw new Error("COD amount is invalid.");
  return value;
}

function formatNumber(value: number) {
  return value.toFixed(2);
}

function timestamp() {
  return new Date()
    .toISOString()
    .replace(/[^0-9]/g, "")
    .slice(0, 14);
}

export function buildSamedayAddressPayload(
  order: ShopifyOrderPayload,
  settings: { samedayPickupPoint: string | null; samedayPackageType: string },
  serviceId: number,
) {
  const address = order.shipping_address;
  if (!address || address.country_code?.toUpperCase() !== "RO")
    throw new Error(
      "Sameday address delivery supports Romanian destinations only.",
    );
  const county =
    ROMANIAN_COUNTIES[String(address.province_code || "").toUpperCase()];
  if (!county) throw new Error("Delivery county is missing or invalid.");
  const name = String(
    address.name || `${address.first_name || ""} ${address.last_name || ""}`,
  ).trim();
  const phone = resolvePhone(order, address);
  const city = String(address.city || "").trim();
  const street = [address.address1, address.address2]
    .filter(Boolean)
    .join(" ")
    .trim();
  if (!name || !phone || !city || !street)
    throw new Error("Delivery name, phone, locality and address are required.");
  const pickupPoint = Number(settings.samedayPickupPoint);
  if (!Number.isInteger(pickupPoint) || pickupPoint <= 0)
    throw new Error("SameDay pickup point is missing.");
  const packageType = Number(settings.samedayPackageType);
  if (![0, 1, 2].includes(packageType))
    throw new Error("SameDay package type is invalid.");
  const weight = resolveOrderWeightKg(order);
  const orderId = resolveReadableOrderId(order);
  return {
    pickupPoint,
    packageType,
    packageNumber: 1,
    packageWeight: weight,
    service: serviceId,
    awbPayment: 1,
    cashOnDelivery: resolveCodValue(order),
    cashOnDeliveryReturns: 0,
    insuredValue: 0,
    thirdPartyPickup: 0,
    awbRecipient: {
      name,
      phoneNumber: phone,
      personType: 0,
      postalCode: String(address.zip || ""),
      cityString: city,
      countyString: county,
      address: street,
      email: String(order.email || order.customer?.email || ""),
    },
    observation: `Order ${order.name || orderId}`,
    clientInternalReference: `SHOPIFY-${orderId}-${timestamp()}`,
    parcels: [{ weight }],
  };
}
