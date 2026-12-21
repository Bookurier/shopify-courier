import {
  resolveCodValue,
  resolveReadableOrderId,
  type ShopifyOrderPayload,
} from "../../payload-builders.server";
export type GlsPickupSettings = {
  glsClientNumber: string;
  glsPickupName: string;
  glsPickupStreet: string;
  glsPickupCity: string;
  glsPickupPostcode: string;
  glsPickupPhone: string;
};
export function validateGlsPickup(settings: GlsPickupSettings) {
  if (
    !/^[1-9][0-9]*$/.test(settings.glsClientNumber) ||
    Number(settings.glsClientNumber) > 2147483647
  )
    throw new Error("A valid GLS client number is required.");
  if (
    [
      settings.glsPickupName,
      settings.glsPickupStreet,
      settings.glsPickupCity,
      settings.glsPickupPostcode,
      settings.glsPickupPhone,
    ].some((value) => !value.trim())
  )
    throw new Error(
      "GLS pickup name, address, locality, postcode and phone are required.",
    );
}
export function buildGlsRequest(
  order: ShopifyOrderPayload,
  settings: GlsPickupSettings,
) {
  validateGlsPickup(settings);
  const address = order.shipping_address;
  if (!address || address.country_code?.toUpperCase() !== "RO")
    throw new Error("GLS supports Romanian delivery addresses only.");
  const name = String(
    address.name || `${address.first_name || ""} ${address.last_name || ""}`,
  ).trim();
  const company = String(address.company || "").trim();
  const street = String(address.address1 || "").trim(),
    city = String(address.city || "").trim(),
    zip = String(address.zip || "").trim();
  const phone = String(
    address.phone || order.phone || order.customer?.phone || "",
  ).replace(/[^0-9+]/g, "");
  if (!(company || name) || !street || !city || !zip || !phone)
    throw new Error(
      "Delivery name, address, locality, postcode and phone are required.",
    );
  const reference = `SHOPIFY-${resolveReadableOrderId(order)}`;
  const cod = Math.round(resolveCodValue(order) * 100) / 100;
  return {
    ParcelList: [
      {
        ClientNumber: Number(settings.glsClientNumber),
        ClientReference: reference,
        Count: 1,
        Content: `Order ${order.name || resolveReadableOrderId(order)}`,
        CODAmount: cod,
        CODCurrency: "RON",
        CODReference: cod > 0 ? reference : "",
        PickupDate: `/Date(${Date.now()})/`,
        PickupAddress: {
          Name: settings.glsPickupName,
          ContactName: settings.glsPickupName,
          Street: settings.glsPickupStreet,
          HouseNumberInfo: "",
          City: settings.glsPickupCity,
          ZipCode: settings.glsPickupPostcode,
          CountryIsoCode: "RO",
          ContactPhone: settings.glsPickupPhone,
          ContactEmail: "",
        },
        DeliveryAddress: {
          Name: company || name,
          ContactName: name,
          Street: street,
          HouseNumberInfo: String(address.address2 || "").trim(),
          City: city,
          ZipCode: zip,
          CountryIsoCode: "RO",
          ContactPhone: phone,
          ContactEmail: String(order.email || order.customer?.email || ""),
        },
        ServiceList: [],
      },
    ],
    WebshopEngine: "Shopify",
    PrintPosition: 1,
    ShowPrintDialog: false,
    TypeOfPrinter: "A4_2x2",
  };
}
export type GlsShipmentRequest = ReturnType<typeof buildGlsRequest>;
