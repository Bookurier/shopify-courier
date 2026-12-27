import { validateDragonOptions } from "./couriers/dragon/request";
import { validateGlsPickup } from "./couriers/gls/request";
import { fanDimensions } from "./couriers/fan/request";
import { validateRouting } from "../lib/courier-routing";
import prisma from "../db.server";
import {
  BOOKURIER_SERVICES,
  CHECKOUT_LOCKER_ELIGIBLE,
  CHECKOUT_LOCKER_NOT_CONFIGURED,
  SAMEDAY_PACKAGE_TYPES,
} from "../lib/bookurier.constants";

export type SettingsInput = {
  dragonEnabled?: boolean;
  dragonApiKey?: string;
  dragonBranchId?: string;
  dragonCodPaymentType?: string;
  glsEnabled?: boolean;
  glsUsername?: string;
  glsPassword?: string;
  glsEnvironment?: string;
  glsClientNumber?: string;
  glsPickupName?: string;
  glsPickupStreet?: string;
  glsPickupCity?: string;
  glsPickupPostcode?: string;
  glsPickupPhone?: string;

  fanEnabled?: boolean;
  fanUsername?: string;
  fanPassword?: string;
  fanClientId?: string;
  fanLength?: string;
  fanWidth?: string;
  fanHeight?: string;

  dpdEnabled?: boolean;
  dpdUsername?: string;
  dpdPassword?: string;
  bookurierEnabled: boolean;
  bookurierUsername: string;
  bookurierPassword: string;
  bookurierApiKey: string;
  bookurierPickupPoint: string;
  bookurierDefaultService: string;
  samedayEnabled: boolean;
  samedayAddressEnabled?: boolean;
  samedayEnvironment: string;
  samedayUsername: string;
  samedayPassword: string;
  samedayPickupPoint: string;
  samedayPackageType: string;
  checkoutLockerStatus: string;
  autoAwbEnabled: boolean;
  autoAwbStatusNames: string;
  bookurierShippingNames: string;
  samedayShippingNames: string;
};

const DEFAULT_SAMEDAY_SHIPPING_NAMES =
  "SameDay Locker,Sameday Locker,SameDay,Sameday";

export async function getOrCreateSettings(shop: string) {
  return prisma.shopSettings.upsert({
    where: { shop },
    update: {},
    create: { shop },
  });
}

export async function saveSettings(shop: string, input: SettingsInput) {
  const current = await getOrCreateSettings(shop);
  const dragon = {
    dragonEnabled: input.dragonEnabled ?? current.dragonEnabled,
    dragonApiKey: input.dragonApiKey?.trim()
      ? input.dragonApiKey.trim()
      : current.dragonApiKey,
    dragonBranchId: input.dragonBranchId?.trim() ?? current.dragonBranchId,
    dragonCodPaymentType:
      input.dragonCodPaymentType?.trim() ?? current.dragonCodPaymentType,
  };
  const gls = {
    glsEnabled: input.glsEnabled ?? current.glsEnabled,
    glsUsername: input.glsUsername?.trim() ?? current.glsUsername,
    glsPassword: input.glsPassword?.trim()
      ? input.glsPassword
      : current.glsPassword,
    glsEnvironment: input.glsEnvironment?.trim() ?? current.glsEnvironment,
    glsClientNumber: input.glsClientNumber?.trim() ?? current.glsClientNumber,
    glsPickupName: input.glsPickupName?.trim() ?? current.glsPickupName,
    glsPickupStreet: input.glsPickupStreet?.trim() ?? current.glsPickupStreet,
    glsPickupCity: input.glsPickupCity?.trim() ?? current.glsPickupCity,
    glsPickupPostcode:
      input.glsPickupPostcode?.trim() ?? current.glsPickupPostcode,
    glsPickupPhone: input.glsPickupPhone?.trim() ?? current.glsPickupPhone,
  };
  const fan = {
    fanEnabled: input.fanEnabled ?? current.fanEnabled,
    fanUsername: input.fanUsername?.trim() ?? current.fanUsername,
    fanPassword: input.fanPassword?.trim()
      ? input.fanPassword
      : current.fanPassword,
    fanClientId: input.fanClientId?.trim() ?? current.fanClientId,
    fanLength: input.fanLength?.trim() ?? current.fanLength,
    fanWidth: input.fanWidth?.trim() ?? current.fanWidth,
    fanHeight: input.fanHeight?.trim() ?? current.fanHeight,
  };
  const dpdEnabled = input.dpdEnabled ?? current.dpdEnabled;
  const dpdUsername = input.dpdUsername?.trim() ?? current.dpdUsername;
  const dpdPassword = input.dpdPassword?.trim()
    ? input.dpdPassword
    : current.dpdPassword;
  const errors = validateSettings(
    {
      ...input,
      samedayAddressEnabled:
        input.samedayAddressEnabled ?? current.samedayAddressEnabled,
    },
    {
      bookurierPassword: current.bookurierPassword,
      samedayPassword: current.samedayPassword,
    },
  );

  if (dpdEnabled && (!dpdUsername || !dpdPassword))
    errors.push("DPD API username and password are required.");
  if (fan.fanEnabled) {
    if (
      !fan.fanUsername ||
      !fan.fanPassword ||
      !Number.isInteger(Number(fan.fanClientId)) ||
      Number(fan.fanClientId) <= 0
    )
      errors.push(
        "FAN Courier credentials and a positive client ID are required.",
      );
    try {
      fanDimensions(fan);
    } catch (error) {
      errors.push(
        error instanceof Error ? error.message : "Invalid FAN dimensions.",
      );
    }
  }
  if (!["prod", "demo"].includes(gls.glsEnvironment))
    errors.push("Invalid GLS environment.");
  if (gls.glsEnabled) {
    if (!gls.glsUsername || !gls.glsPassword)
      errors.push("GLS API username and password are required.");
    try {
      validateGlsPickup(gls);
    } catch (error) {
      errors.push(
        error instanceof Error ? error.message : "Invalid GLS pickup settings.",
      );
    }
  }
  if (dragon.dragonEnabled) {
    if (!dragon.dragonApiKey || /[\r\n]/.test(dragon.dragonApiKey))
      errors.push("A valid Dragon API key is required.");
    try {
      validateDragonOptions(dragon);
    } catch (error) {
      errors.push(
        error instanceof Error ? error.message : "Invalid Dragon settings.",
      );
    }
  }
  if (errors.length > 0) {
    return { ok: false as const, errors };
  }

  const samedayUsername = input.samedayUsername.trim();
  const samedayPassword =
    input.samedayPassword.trim() !== ""
      ? input.samedayPassword
      : current.samedayPassword;
  const samedayEnvironment = normalizeSamedayEnvironment(
    input.samedayEnvironment,
  );
  const samedayAccountChanged =
    samedayUsername !== current.samedayUsername ||
    samedayPassword !== current.samedayPassword ||
    samedayEnvironment !== current.samedayEnvironment;
  const settings = await prisma.shopSettings.update({
    where: { shop },
    data: {
      ...dragon,
      ...gls,
      ...fan,
      dpdEnabled,
      dpdUsername,
      dpdPassword,
      bookurierEnabled: input.bookurierEnabled,
      bookurierUsername: input.bookurierUsername.trim(),
      bookurierPassword:
        input.bookurierPassword.trim() !== ""
          ? input.bookurierPassword
          : current.bookurierPassword,
      bookurierApiKey: input.bookurierApiKey.trim(),
      bookurierPickupPoint: input.bookurierPickupPoint.trim(),
      bookurierDefaultService: input.bookurierDefaultService,
      samedayEnabled: input.samedayEnabled,
      samedayAddressEnabled:
        input.samedayAddressEnabled ?? current.samedayAddressEnabled,
      samedayEnvironment,
      samedayUsername,
      samedayPassword,
      ...(samedayAccountChanged ? { samedayServicesCache: "{}" } : {}),
      samedayPickupPoint: input.samedayPickupPoint.trim(),
      samedayPackageType: input.samedayPackageType,
      checkoutLockerStatus: normalizeCheckoutLockerStatus(
        input.checkoutLockerStatus,
      ),
      autoAwbEnabled: input.autoAwbEnabled,
      autoAwbStatusNames: input.autoAwbStatusNames.trim() || "paid",
      bookurierShippingNames:
        input.bookurierShippingNames.trim() || "Bookurier",
      samedayShippingNames:
        input.samedayShippingNames.trim() || DEFAULT_SAMEDAY_SHIPPING_NAMES,
    },
  });

  return { ok: true as const, settings };
}

export function settingsFromForm(formData: FormData): SettingsInput {
  return {
    dragonEnabled: formData.has("dragonPresent")
      ? formData.get("dragonEnabled") === "on"
      : undefined,
    dragonApiKey: formData.has("dragonPresent")
      ? stringValue(formData, "dragonApiKey")
      : undefined,
    dragonBranchId: formData.has("dragonPresent")
      ? stringValue(formData, "dragonBranchId")
      : undefined,
    dragonCodPaymentType: formData.has("dragonPresent")
      ? stringValue(formData, "dragonCodPaymentType")
      : undefined,
    glsEnabled: formData.has("glsPresent")
      ? formData.get("glsEnabled") === "on"
      : undefined,
    glsUsername: formData.has("glsPresent")
      ? stringValue(formData, "glsUsername")
      : undefined,
    glsPassword: formData.has("glsPresent")
      ? stringValue(formData, "glsPassword")
      : undefined,
    glsEnvironment: formData.has("glsPresent")
      ? stringValue(formData, "glsEnvironment")
      : undefined,
    glsClientNumber: formData.has("glsPresent")
      ? stringValue(formData, "glsClientNumber")
      : undefined,
    glsPickupName: formData.has("glsPresent")
      ? stringValue(formData, "glsPickupName")
      : undefined,
    glsPickupStreet: formData.has("glsPresent")
      ? stringValue(formData, "glsPickupStreet")
      : undefined,
    glsPickupCity: formData.has("glsPresent")
      ? stringValue(formData, "glsPickupCity")
      : undefined,
    glsPickupPostcode: formData.has("glsPresent")
      ? stringValue(formData, "glsPickupPostcode")
      : undefined,
    glsPickupPhone: formData.has("glsPresent")
      ? stringValue(formData, "glsPickupPhone")
      : undefined,

    fanEnabled: formData.has("fanPresent")
      ? formData.get("fanEnabled") === "on"
      : undefined,
    fanUsername: formData.has("fanPresent")
      ? stringValue(formData, "fanUsername")
      : undefined,
    fanPassword: formData.has("fanPresent")
      ? stringValue(formData, "fanPassword")
      : undefined,
    fanClientId: formData.has("fanPresent")
      ? stringValue(formData, "fanClientId")
      : undefined,
    fanLength: formData.has("fanPresent")
      ? stringValue(formData, "fanLength")
      : undefined,
    fanWidth: formData.has("fanPresent")
      ? stringValue(formData, "fanWidth")
      : undefined,
    fanHeight: formData.has("fanPresent")
      ? stringValue(formData, "fanHeight")
      : undefined,

    dpdEnabled: formData.has("dpdPresent")
      ? formData.get("dpdEnabled") === "on"
      : undefined,
    dpdUsername: formData.has("dpdPresent")
      ? stringValue(formData, "dpdUsername")
      : undefined,
    dpdPassword: formData.has("dpdPresent")
      ? stringValue(formData, "dpdPassword")
      : undefined,
    bookurierEnabled: formData.get("bookurierEnabled") === "on",
    bookurierUsername: stringValue(formData, "bookurierUsername"),
    bookurierPassword: stringValue(formData, "bookurierPassword"),
    bookurierApiKey: stringValue(formData, "bookurierApiKey"),
    bookurierPickupPoint: stringValue(formData, "bookurierPickupPoint"),
    bookurierDefaultService:
      stringValue(formData, "bookurierDefaultService") || "9",
    samedayEnabled: formData.get("samedayEnabled") === "on",
    samedayAddressEnabled: formData.has("samedayAddressPresent")
      ? formData.get("samedayAddressEnabled") === "on"
      : undefined,
    samedayEnvironment: stringValue(formData, "samedayEnvironment") || "prod",
    samedayUsername: stringValue(formData, "samedayUsername"),
    samedayPassword: stringValue(formData, "samedayPassword"),
    samedayPickupPoint: stringValue(formData, "samedayPickupPoint"),
    samedayPackageType: stringValue(formData, "samedayPackageType") || "0",
    checkoutLockerStatus:
      stringValue(formData, "checkoutLockerStatus") ||
      CHECKOUT_LOCKER_NOT_CONFIGURED,
    autoAwbEnabled: formData.get("autoAwbEnabled") === "on",
    autoAwbStatusNames: stringValue(formData, "autoAwbStatusNames") || "paid",
    bookurierShippingNames: stringValue(formData, "bookurierShippingNames"),
    samedayShippingNames: stringValue(formData, "samedayShippingNames"),
  };
}

export function splitConfiguredNames(value: string | null | undefined) {
  return (value || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function validateSettings(
  input: SettingsInput,
  current: { bookurierPassword: string | null; samedayPassword: string | null },
) {
  const errors: string[] = [];
  const serviceIds = BOOKURIER_SERVICES.map((service) => service.id);
  const packageTypeIds = SAMEDAY_PACKAGE_TYPES.map((type) => type.id);

  if (input.bookurierEnabled) {
    if (input.bookurierUsername.trim() === "") {
      errors.push("Bookurier API username is required.");
    }

    if (input.bookurierPassword.trim() === "" && !current.bookurierPassword) {
      errors.push("Bookurier API password is required.");
    }

    if (Number(input.bookurierPickupPoint) <= 0) {
      errors.push("Bookurier default pickup point must be a positive number.");
    }

    if (
      !serviceIds.includes(
        input.bookurierDefaultService as (typeof serviceIds)[number],
      )
    ) {
      errors.push("Bookurier default service is invalid.");
    }
  }

  if (input.samedayEnabled) {
    if (
      normalizeCheckoutLockerStatus(input.checkoutLockerStatus) !==
      CHECKOUT_LOCKER_ELIGIBLE
    ) {
      errors.push(
        "SameDay Locker requires checkout UI extension access on an eligible store or Shopify Plus store.",
      );
    }
  }
  if (input.samedayEnabled || input.samedayAddressEnabled) {
    if (input.samedayUsername.trim() === "") {
      errors.push("SameDay API username is required when SameDay is enabled.");
    }

    if (input.samedayPassword.trim() === "" && !current.samedayPassword) {
      errors.push("SameDay API password is required.");
    }
  }

  if (
    !packageTypeIds.includes(
      input.samedayPackageType as (typeof packageTypeIds)[number],
    )
  ) {
    errors.push("SameDay package type is invalid.");
  }

  return errors;
}

function normalizeSamedayEnvironment(environment: string) {
  return environment.toLowerCase() === "demo" ? "demo" : "prod";
}

function normalizeCheckoutLockerStatus(status: string) {
  return status === CHECKOUT_LOCKER_ELIGIBLE
    ? CHECKOUT_LOCKER_ELIGIBLE
    : CHECKOUT_LOCKER_NOT_CONFIGURED;
}

function stringValue(formData: FormData, key: string) {
  return String(formData.get(key) || "").trim();
}

export async function saveCourierRouting(shop: string, value: unknown) {
  const routing = validateRouting(value);
  await getOrCreateSettings(shop);
  await prisma.shopSettings.update({
    where: { shop },
    data: {
      defaultCouriers: JSON.stringify(routing.defaults),
      courierRules: JSON.stringify(routing.rules),
    },
  });
  return routing;
}
