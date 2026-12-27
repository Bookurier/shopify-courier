import type { ShopSettings } from "@prisma/client";
import { BookurierClient, extractBookurierAwbCode } from "../bookurier.server";
import {
  buildBookurierPayload,
  type ShopifyOrderPayload,
} from "../payload-builders.server";
import type { AwbCreationAttempt, CourierProvider, IssuedAwb } from "./types";

export class BookurierProvider implements CourierProvider {
  readonly trackingCompany = "Bookurier";
  private readonly client: BookurierClient;

  constructor(private readonly settings: ShopSettings) {
    this.client = new BookurierClient(
      settings.bookurierUsername || "",
      settings.bookurierPassword || "",
      settings.bookurierApiKey || "",
    );
  }

  async prepare(order: ShopifyOrderPayload): Promise<AwbCreationAttempt[]> {
    if (!this.settings.bookurierEnabled || !this.client.isConfigured())
      throw new Error("Bookurier is disabled or its credentials are missing.");
    const pickup = Number(this.settings.bookurierPickupPoint);
    if (!Number.isSafeInteger(pickup) || pickup <= 0)
      throw new Error("Bookurier pickup point must be a positive integer.");
    const requestPayload = buildBookurierPayload(order, this.settings);
    return [
      {
        requestPayload,
        create: async () => {
          const response = await this.client.createAwb(requestPayload);
          const awbCode = extractBookurierAwbCode(response);
          if (!awbCode) {
            throw new Error("Bookurier did not return an AWB code.");
          }
          return { awbCode, response, labelUrl: null };
        },
      },
    ];
  }

  canRetryCreation() {
    return false;
  }

  hasInitialTracking() {
    return this.client.hasTrackingConfiguration();
  }

  getTracking(awb: IssuedAwb) {
    return this.client.getAwbHistory(awb.awbCode);
  }

  async getLabel(awb: IssuedAwb) {
    const content = await this.client.printAwbs([awb.awbCode], "pdf", "m", 0);
    return {
      filename: `bookurier-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: content,
    };
  }
}
