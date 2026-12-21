// Address providers only. Locker delivery is never routed through these lists.
export const ADDRESS_COURIERS: Record<string, string> = {
  bookurier: "Bookurier",
  sameday: "Sameday",
  dpd: "DPD",
  fan: "FAN Courier",
  gls: "GLS",
  dragon: "Dragon Star Curier",
};

// Romanian ISO 3166-2 subdivisions, using Shopify's country-scoped province codes.
export const ROMANIAN_COUNTIES: Record<string, string> = {
  AB: "Alba",
  AR: "Arad",
  AG: "Argeș",
  BC: "Bacău",
  BH: "Bihor",
  BN: "Bistrița-Năsăud",
  BT: "Botoșani",
  BV: "Brașov",
  BR: "Brăila",
  B: "București",
  BZ: "Buzău",
  CL: "Călărași",
  CS: "Caraș-Severin",
  CJ: "Cluj",
  CT: "Constanța",
  CV: "Covasna",
  DB: "Dâmbovița",
  DJ: "Dolj",
  GL: "Galați",
  GR: "Giurgiu",
  GJ: "Gorj",
  HR: "Harghita",
  HD: "Hunedoara",
  IL: "Ialomița",
  IS: "Iași",
  IF: "Ilfov",
  MM: "Maramureș",
  MH: "Mehedinți",
  MS: "Mureș",
  NT: "Neamț",
  OT: "Olt",
  PH: "Prahova",
  SJ: "Sălaj",
  SM: "Satu Mare",
  SB: "Sibiu",
  SV: "Suceava",
  TR: "Teleorman",
  TM: "Timiș",
  TL: "Tulcea",
  VS: "Vaslui",
  VL: "Vâlcea",
  VN: "Vrancea",
};
export type CourierRule = {
  county: string;
  locality: string;
  couriers: string[];
};
export type CourierRouting = { defaults: string[]; rules: CourierRule[] };
export function normalizeLocality(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[-\s]+/g, " ")
    .trim();
}
export function validateCourierList(value: unknown): string[] {
  if (!Array.isArray(value) || !value.length)
    throw new Error("Select at least one courier.");
  if (
    value.some(
      (x) => typeof x !== "string" || !Object.hasOwn(ADDRESS_COURIERS, x),
    )
  )
    throw new Error("Select an available address courier.");
  if (new Set(value).size !== value.length)
    throw new Error("Each courier can appear only once in a list.");
  return [...value];
}
export function validateRouting(value: unknown): CourierRouting {
  if (!value || typeof value !== "object")
    throw new Error("Invalid courier rules.");
  const input = value as { defaults?: unknown; rules?: unknown };
  const defaults = validateCourierList(input.defaults);
  if (!Array.isArray(input.rules)) throw new Error("Invalid courier rules.");
  const seen = new Set<string>();
  const rules = input.rules.map((row) => {
    if (
      !row ||
      typeof row.county !== "string" ||
      !Object.hasOwn(ROMANIAN_COUNTIES, row.county) ||
      typeof row.locality !== "string"
    )
      throw new Error("Select a Romanian county for each rule.");
    const locality = row.locality.trim();
    if (
      locality.length > 100 ||
      /[<>]/.test(locality) ||
      [...locality].some((char) => char.charCodeAt(0) < 32)
    )
      throw new Error("Invalid locality.");
    const key = row.county + ":" + normalizeLocality(locality);
    if (seen.has(key))
      throw new Error(
        "Only one rule is allowed for the same county and locality.",
      );
    seen.add(key);
    return {
      county: row.county,
      locality,
      couriers: validateCourierList(row.couriers),
    };
  });
  return { defaults, rules };
}
export function readRouting(settings: {
  defaultCouriers: string;
  courierRules: string;
}): CourierRouting {
  return validateRouting({
    defaults: JSON.parse(settings.defaultCouriers),
    rules: JSON.parse(settings.courierRules),
  });
}
export function resolveCourierPlan(
  routing: CourierRouting,
  address?: {
    country_code?: string;
    province_code?: string;
    city?: string;
  } | null,
): string[] {
  if (!address) throw new Error("Delivery address is missing.");
  if (address.country_code?.toUpperCase() !== "RO")
    return [...routing.defaults];
  const county = String(address.province_code || "").toUpperCase();
  const locality = normalizeLocality(address.city || "");
  const matches = routing.rules.filter((rule) => rule.county === county);
  const rule =
    matches.find(
      (rule) => rule.locality && normalizeLocality(rule.locality) === locality,
    ) || matches.find((rule) => !rule.locality);
  return [...(rule?.couriers || routing.defaults)];
}
