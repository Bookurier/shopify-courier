import { CourierFailure } from "./failure";
import type { ShopSettings } from "@prisma/client";
import { SamedayClient, extractSamedayAwbCode } from "../sameday.server";
import {
  buildSamedayAddressPayload,
  type ShopifyOrderPayload,
} from "../payload-builders.server";
import type { CourierProvider, IssuedAwb } from "./types";

export class SamedayProvider implements CourierProvider {
  readonly trackingCompany = "SameDay";
  private readonly client: SamedayClient;
  constructor(private readonly settings: ShopSettings) {
    this.client = new SamedayClient(
      settings.samedayUsername || "",
      settings.samedayPassword || "",
      settings.samedayEnvironment,
    );
  }
  async prepare(order: ShopifyOrderPayload) {
    if (!this.settings.samedayAddressEnabled)
      throw new Error("Sameday address delivery is disabled.");
    if (!this.client.isConfigured())
      throw new Error("SameDay API credentials are missing.");
    // Validate before the read-only service lookup; no guessed account-specific ID.
    const requestPayload = buildSamedayAddressPayload(order, this.settings, 0);
    requestPayload.service = await this.resolveService();
    return [
      {
        requestPayload,
        create: async () => {
          const response = await this.client.createAwb(requestPayload);
          const awbCode = extractSamedayAwbCode(response);
          if (!awbCode) throw new Error("SameDay did not return an AWB code.");
          return { awbCode, response };
        },
      },
    ];
  }
  private async resolveService() {
    for (let page = 1; page <= 100; page++) {
      const services = await this.client.getServices(page, 100);
      if (
        services.some(
          (item) =>
            !item ||
            typeof item.serviceCode !== "string" ||
            !item.serviceCode ||
            (typeof item.id !== "number" &&
              (typeof item.id !== "string" || !/^[0-9]+$/.test(item.id))) ||
            !Number.isSafeInteger(Number(item.id)) ||
            Number(item.id) <= 0,
        )
      )
        throw new Error("SameDay returned an incomplete service list.");
      const service = services.find(
        (item) =>
          String(item.serviceCode) === "24" &&
          Number.isInteger(Number(item.id)) &&
          Number(item.id) > 0,
      );
      if (service) return Number(service.id);
      if (services.length < 100)
        throw new CourierFailure(
          "SameDay 24H address delivery is not available on this account.",
          "refused",
        );
    }
    throw new Error("SameDay service list could not be fully loaded.");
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
    return {
      filename: `sameday-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: Buffer.from(await this.client.downloadAwbPdf(awb.awbCode, "A6")),
    };
  }
}
