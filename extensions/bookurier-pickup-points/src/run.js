const PROVIDER = {
  name: "SameDay",
  logoUrl:
    "https://cdn.shopify.com/s/files/1/0628/3830/9033/files/shopify_icon_146101.png?v=1706120545",
};

export function run(input) {
  if (input.deliveryAddress?.countryCode !== "RO") {
    return { operations: [] };
  }

  const lockers = parseLockers(input.fetchResult);

  return {
    operations: lockers.map((locker) => ({
      add: buildPickupPointDeliveryOption(locker),
    })),
  };
}

function parseLockers(fetchResult) {
  if (!fetchResult || fetchResult.status < 200 || fetchResult.status >= 300) {
    return [];
  }

  try {
    const parsed = JSON.parse(fetchResult.body || "{}");
    return Array.isArray(parsed.lockers) ? parsed.lockers.slice(0, 20) : [];
  } catch {
    return [];
  }
}

function buildPickupPointDeliveryOption(locker) {
  const lockerId = String(locker.lockerId || locker.id || "").trim();

  return {
    cost: null,
    metafields: [
      {
        namespace: "bookurier",
        key: "courier",
        type: "single_line_text_field",
        value: "sameday_locker",
      },
      {
        namespace: "bookurier",
        key: "locker_id",
        type: "single_line_text_field",
        value: lockerId,
      },
    ],
    pickupPoint: {
      externalId: lockerId,
      name: String(locker.name || `easybox ${lockerId}`),
      provider: PROVIDER,
      address: {
        address1: String(locker.address1 || locker.address || locker.name || ""),
        address2: null,
        city: String(locker.city || ""),
        country: "Romania",
        countryCode: "RO",
        latitude: numberOrNull(locker.latitude),
        longitude: numberOrNull(locker.longitude),
        phone: null,
        province: String(locker.province || locker.county || ""),
        provinceCode: String(locker.provinceCode || ""),
        zip: String(locker.zip || locker.postalCode || ""),
      },
      businessHours: buildAlwaysOpenBusinessHours(),
    },
  };
}

function buildAlwaysOpenBusinessHours() {
  return [
    "MONDAY",
    "TUESDAY",
    "WEDNESDAY",
    "THURSDAY",
    "FRIDAY",
    "SATURDAY",
    "SUNDAY",
  ].map((day) => ({
    day,
    periods: [{ openingTime: "00:00:00", closingTime: "23:59:00" }],
  }));
}

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
