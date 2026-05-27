export const COURIER_BOOKURIER = "bookurier";
export const COURIER_SAMEDAY_LOCKER = "sameday_locker";

export const CHECKOUT_LOCKER_NOT_CONFIGURED = "not_configured";
export const CHECKOUT_LOCKER_ELIGIBLE = "eligible";


export const PANEL_STATUS_PENDING = "pending";
export const PANEL_STATUS_GENERATED = "generated";
export const PANEL_STATUS_ERROR = "error";

export const BOOKURIER_API_BASE_URL = "https://portal.bookurier.ro/api/";
export const SAMEDAY_API_BASE_URL_PROD = "https://api.sameday.ro";
export const SAMEDAY_API_BASE_URL_DEMO = "https://sameday-api.demo.zitec.com";

export const BOOKURIER_SERVICES = [
  { id: "1", name: "Bucuresti 24h (1)" },
  { id: "3", name: "Metropolitan (3)" },
  { id: "5", name: "Ilfov Extins (5)" },
  { id: "7", name: "Bucuresti Today (7)" },
  { id: "8", name: "National Economic (8)" },
  { id: "9", name: "National 24 (9)" },
  { id: "11", name: "National Premium (11)" },
] as const;

export const SAMEDAY_PACKAGE_TYPES = [
  { id: "0", name: "Parcel" },
  { id: "1", name: "Envelope" },
  { id: "2", name: "Large package" },
] as const;
