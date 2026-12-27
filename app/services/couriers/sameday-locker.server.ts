import type { ShopSettings, SamedayLocker } from "@prisma/client";
import prisma from "../../db.server";
import { findActiveLocker } from "../locker.server";
import {
  buildSamedayPayload,
  type ShopifyOrderPayload,
} from "../payload-builders.server";
import { SamedayClient, extractSamedayAwbCode } from "../sameday.server";
import type { AwbCreationAttempt, CourierProvider, IssuedAwb } from "./types";

export class SamedayLockerProvider implements CourierProvider {
  readonly trackingCompany = "SameDay";
  private readonly client: SamedayClient;

  constructor(private readonly settings: ShopSettings) {
    this.client = new SamedayClient(
      settings.samedayUsername || "",
      settings.samedayPassword || "",
      settings.samedayEnvironment,
    );
  }

  async prepare(order: ShopifyOrderPayload, lockerId: string | null) {
    if (!this.settings.samedayEnabled) {
      throw new Error("SameDay Locker is disabled.");
    }
    if (!this.client.isConfigured())
      throw new Error("SameDay API credentials are missing.");
    if (!lockerId) {
      throw new Error("No SameDay locker selected for this order.");
    }
    const locker = await findActiveLocker(this.settings.shop, lockerId);
    if (!locker) {
      throw new Error("Selected SameDay locker is no longer active.");
    }
    if (locker.boxesCount <= 0) {
      throw new Error(
        "Selected SameDay locker has no available boxes. Re-sync the order or choose another pickup point.",
      );
    }
    const services = await resolveSamedayServiceCandidates(
      this.settings,
      this.client,
      locker.boxesCount,
    );
    return this.attempts(order, locker, lockerId, services);
  }

  private *attempts(
    order: ShopifyOrderPayload,
    locker: SamedayLocker,
    lockerId: string,
    services: number[],
  ): Iterable<AwbCreationAttempt> {
    for (const serviceId of services) {
      const requestPayload = buildSamedayPayload(
        order,
        this.settings,
        locker,
        serviceId,
      );
      yield {
        requestPayload,
        create: async () => {
          const response = await this.client.createAwb(requestPayload);
          const awbCode = extractSamedayAwbCode(response);
          if (!awbCode) {
            throw new Error("SameDay did not return an AWB code.");
          }
          return { awbCode, response, lockerId };
        },
      };
    }
  }

  canRetryCreation() {
    return false;
  }

  hasInitialTracking() {
    return true;
  }

  getTracking(awb: IssuedAwb) {
    return this.client.getAwbStatus(awb.awbCode);
  }

  async getLabel(awb: IssuedAwb) {
    const content = await this.client.downloadAwbPdf(awb.awbCode, "A6");
    return {
      filename: `sameday-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: Buffer.from(content),
    };
  }
}

async function resolveSamedayServiceCandidates(
  original: ShopSettings,
  client: SamedayClient,
  boxesCount: number,
) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop: original.shop },
  });
  if (
    settings.samedayUsername !== original.samedayUsername ||
    settings.samedayPassword !== original.samedayPassword ||
    settings.samedayEnvironment !== original.samedayEnvironment
  )
    throw new Error(
      "SameDay account settings changed. Retry preparation with the current settings.",
    );
  const serviceMap = parseServiceMap(settings.samedayServicesCache);
  const code = boxesCount > 0 ? "LN" : "LH";
  const cached = serviceId(serviceMap[code]);
  if (cached) return [cached];
  const matches = new Set<number>();
  for (let page = 1; page <= 100; page++) {
    const services = await client.getServices(page, 100);
    for (const service of services) {
      const id = serviceId(service?.id);
      const value = service?.serviceCode ?? service?.code;
      if (!id || typeof value !== "string" || !value.trim())
        throw new Error("SameDay returned an incomplete service catalogue.");
      const serviceCode = value.trim().toUpperCase();
      if (serviceCode === code) matches.add(id);
      if (serviceCode === "LN" || serviceCode === "LH")
        serviceMap[serviceCode] = id;
    }
    if (services.length < 100) {
      if (matches.size !== 1)
        throw new Error(
          `SameDay ${code} service is unavailable or ambiguous on this account.`,
        );
      const result = await prisma.shopSettings.updateMany({
        where: {
          shop: settings.shop,
          samedayUsername: settings.samedayUsername,
          samedayPassword: settings.samedayPassword,
          samedayEnvironment: settings.samedayEnvironment,
        },
        data: { samedayServicesCache: JSON.stringify(serviceMap) },
      });
      if (result.count !== 1)
        throw new Error(
          "SameDay account settings changed. Retry preparation with the current settings.",
        );
      return [[...matches][0]];
    }
  }
  throw new Error("SameDay service catalogue could not be fully loaded.");
}

function serviceId(value: unknown) {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || !/^[0-9]+$/.test(value))
  )
    return 0;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
}
function parseServiceMap(value: string | null): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch {
    return {};
  }
}
