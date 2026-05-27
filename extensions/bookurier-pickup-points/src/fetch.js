export function fetch(input) {
  const address = input.deliveryAddress;
  const appUrl = String(input.shop?.metafield?.value || "").trim();
  const shop = String(input.shop?.shopDomain?.value || "").trim();
  const secret = String(input.shop?.pickupPointsSecret?.value || "").trim();

  if (address?.countryCode !== "RO" || !appUrl || !shop) {
    return { request: null };
  }

  const params = new URLSearchParams({
    shop,
    countryCode: address.countryCode || "",
    city: address.city || "",
    provinceCode: address.provinceCode || "",
    latitude: String(address.latitude || ""),
    longitude: String(address.longitude || ""),
  });
  if (secret) {
    params.set("secret", secret);
  }

  return {
    request: {
      method: "GET",
      url: `${appUrl.endsWith("/") ? appUrl.slice(0, -1) : appUrl}/api/pickup-points?${params.toString()}`,
    },
  };
}
