import { CourierFailure } from "../failure";
import { ROMANIAN_COUNTIES } from "../../../lib/courier-routing";
import {
  resolveCodValue,
  resolveOrderWeightKg,
  resolveReadableOrderId,
  type ShopifyOrderPayload,
} from "../../payload-builders.server";
export const DRAGON_COD_TYPES = [
  "cash",
  "bankOrder",
  "cheque",
  "account",
] as const;
export type DragonOptions = {
  dragonBranchId: string;
  dragonCodPaymentType: string;
};
export function validateDragonOptions(settings: DragonOptions) {
  if (
    settings.dragonBranchId !== "" &&
    (!/^[0-9]+$/.test(settings.dragonBranchId) ||
      Number(settings.dragonBranchId) > 2147483647)
  )
    throw new Error("Dragon sender branch ID must be a non-negative integer.");
  if (
    !DRAGON_COD_TYPES.includes(
      settings.dragonCodPaymentType as (typeof DRAGON_COD_TYPES)[number],
    )
  )
    throw new Error("Invalid Dragon cash on delivery payment type.");
}
export function buildDragonRequest(
  order: ShopifyOrderPayload,
  settings: DragonOptions,
) {
  validateDragonOptions(settings);
  const address = order.shipping_address;
  if (!address || address.country_code?.toUpperCase() !== "RO")
    throw new Error("Dragon supports Romanian delivery addresses only.");
  const county =
    ROMANIAN_COUNTIES[String(address.province_code || "").toUpperCase()];
  if (!county) throw new Error("Delivery county is missing or invalid.");
  const name = String(
    address.name || `${address.first_name || ""} ${address.last_name || ""}`,
  ).trim();
  const company = String(address.company || "").trim();
  const street = [address.address1, address.address2]
    .filter(Boolean)
    .join(" ")
    .trim();
  const city = String(address.city || "").trim();
  if (!name || !street || !city)
    throw new Error("Delivery name, locality and address are required.");
  const cod = resolveCodValue(order);
  const weight = resolveOrderWeightKg(order);
  if (weight > 9999)
    throw new CourierFailure(
      "Dragon parcel weight must not exceed 9999 kg.",
      "refused",
    );
  if (cod > 15000)
    throw new CourierFailure(
      "Dragon cash on delivery must not exceed 15000 RON.",
      "refused",
    );
  const phone = String(
    address.phone || order.phone || order.customer?.phone || "",
  ).replace(/[^0-9+]/g, "");
  const email = String(order.email || order.customer?.email || "");
  const postcode = String(address.zip || "");
  return {
    shipmentType: "parcel",
    weight: Math.max(1, weight),
    pieces: 1,
    recipientName: company || name,
    recipientAddress: street,
    recipientCounty: county,
    recipientCity: city,
    notes: `Order ${order.name || resolveReadableOrderId(order)}`,
    recipientContact: name,
    ...(phone ? { recipientPhone: phone } : {}),
    ...(email ? { recipientEmail: email } : {}),
    ...(postcode ? { recipientPostalCode: postcode } : {}),
    ...(Number(settings.dragonBranchId) > 0
      ? { pcId: Number(settings.dragonBranchId) }
      : {}),
    ...(cod > 0
      ? {
          codAmount: Math.round(cod * 100) / 100,
          codPaymentType: settings.dragonCodPaymentType,
        }
      : {}),
  };
}
export type DragonShipmentRequest = ReturnType<typeof buildDragonRequest>;
