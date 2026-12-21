import { ROMANIAN_COUNTIES } from "../../../lib/courier-routing";
import {
  resolveCodValue,
  resolveOrderWeightKg,
  resolveReadableOrderId,
  type ShopifyOrderPayload,
} from "../../payload-builders.server";
export type FanDimensions = {
  fanLength: string;
  fanWidth: string;
  fanHeight: string;
};
export function fanDimensions(settings: FanDimensions) {
  const dimensions = {
    length: Number(settings.fanLength),
    width: Number(settings.fanWidth),
    height: Number(settings.fanHeight),
  };
  if (
    Object.values(dimensions).some(
      (value) => !Number.isFinite(value) || value <= 0 || value > 999,
    )
  )
    throw new Error(
      "FAN Courier parcel dimensions must be greater than zero and at most 999 cm.",
    );
  return dimensions;
}
export function buildFanRequest(
  order: ShopifyOrderPayload,
  settings: FanDimensions,
) {
  const address = order.shipping_address;
  if (!address || address.country_code?.toUpperCase() !== "RO")
    throw new Error("FAN Courier supports Romanian delivery addresses only.");
  const county =
    ROMANIAN_COUNTIES[String(address.province_code || "").toUpperCase()];
  if (!county) throw new Error("Delivery county is missing or invalid.");
  const name = String(
    address.name || `${address.first_name || ""} ${address.last_name || ""}`,
  ).trim();
  const phone = String(
    address.phone || order.phone || order.customer?.phone || "",
  ).replace(/[^0-9+]/g, "");
  const street = [address.address1, address.address2]
    .filter(Boolean)
    .join(" ")
    .trim();
  const locality = String(address.city || "").trim();
  if (!name || !phone || !street || !locality)
    throw new Error("Delivery name, phone, locality and address are required.");
  const cod = resolveCodValue(order);
  return {
    info: {
      service: cod > 0 ? "Cont Colector" : "Standard",
      packages: { parcel: 1, envelope: 0 },
      weight: resolveOrderWeightKg(order),
      cod,
      payment: "sender",
      content: `Order ${order.name || resolveReadableOrderId(order)}`,
      dimensions: fanDimensions(settings),
    },
    recipient: {
      name: String(address.company || "").trim() || name,
      contactPerson: name,
      phone,
      email: String(order.email || order.customer?.email || ""),
      address: { county, locality, street, zipCode: String(address.zip || "") },
    },
  };
}
export type FanShipmentRequest = ReturnType<typeof buildFanRequest>;
