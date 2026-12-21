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
      this.settings.shop,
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

  canRetryCreation(error: unknown) {
    // Existing service-candidate policy; this is not cross-courier fallback.
    return isValidationFailure(error);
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
  shop: string,
  client: SamedayClient,
  boxesCount: number,
) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  let serviceMap = parseServiceMap(settings.samedayServicesCache);

  if (!serviceMap.LN || !serviceMap.LH) {
    try {
      const services = await client.getServices(1, 500);
      for (const service of services) {
        const id = Number(service.id || 0);
        const code = String(
          service.serviceCode || service.code || "",
        ).toUpperCase();
        if (id > 0 && (code === "LN" || code === "LH")) {
          serviceMap[code] = id;
        }
      }

      await prisma.shopSettings.update({
        where: { shop },
        data: { samedayServicesCache: JSON.stringify(serviceMap) },
      });
    } catch {
      serviceMap = { LN: serviceMap.LN || 15, LH: serviceMap.LH || 17 };
    }
  }

  const lockerService = serviceMap.LN || 15;
  const homeService = serviceMap.LH || 17;
  const candidates =
    boxesCount > 0 ? [lockerService, homeService] : [homeService];

  return Array.from(new Set(candidates.filter((id) => id > 0)));
}

function parseServiceMap(value: string | null) {
  const fallback = { LN: 15, LH: 17 };

  try {
    const parsed = JSON.parse(value || "{}") as Record<string, unknown>;
    return {
      LN: Number(parsed.LN || fallback.LN),
      LH: Number(parsed.LH || fallback.LH),
    };
  } catch {
    return fallback;
  }
}

function isValidationFailure(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return (
    message.includes("validation failed") ||
    message.includes("http 400") ||
    message.includes("http 500")
  );
}
