import { ROMANIAN_COUNTIES } from "../../../lib/courier-routing";
import {
  resolveCodValue,
  resolveOrderWeightKg,
  resolveReadableOrderId,
  type ShopifyOrderPayload,
} from "../../payload-builders.server";

export function dpdRecipient(order: ShopifyOrderPayload) {
  const address = order.shipping_address;
  if (!address || address.country_code?.toUpperCase() !== "RO")
    throw new Error("DPD supports Romanian delivery addresses only.");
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
  const city = String(address.city || "").trim();
  if (!name || !phone || !street || !city)
    throw new Error("Delivery name, phone, locality and address are required.");
  return {
    name,
    phone,
    street,
    city,
    county,
    company: String(address.company || "").trim(),
    postcode: String(address.zip || ""),
    email: String(order.email || order.customer?.email || ""),
  };
}
export function buildDpdRequest(
  order: ShopifyOrderPayload,
  siteId: number,
  serviceId: number,
) {
  const data = dpdRecipient(order);
  const cod = resolveCodValue(order);
  return {
    recipient: {
      privatePerson: !data.company,
      clientName: data.company || data.name,
      ...(data.company ? { contactName: data.name } : {}),
      phone1: { number: data.phone },
      email: data.email,
      address: {
        countryId: 642,
        postCode: data.postcode,
        addressNote: data.street,
        siteId,
      },
    },
    service: {
      autoAdjustPickupDate: true,
      serviceId,
      ...(cod > 0
        ? {
            additionalServices: {
              cod: {
                amount: cod,
                currencyCode: "RON",
                includeShippingPrice: false,
              },
            },
          }
        : {}),
    },
    content: {
      parcelsCount: 1,
      totalWeight: resolveOrderWeightKg(order),
      contents: `Order ${order.name || resolveReadableOrderId(order)}`,
      package: "BOX",
    },
    payment: { courierServicePayer: "SENDER" },
    ref1: `SHOPIFY-${resolveReadableOrderId(order)}`,
  };
}
export type DpdShipmentRequest = ReturnType<typeof buildDpdRequest>;
