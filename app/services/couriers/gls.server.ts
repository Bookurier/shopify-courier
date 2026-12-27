import type { ShopSettings } from "@prisma/client";
import type { ShopifyOrderPayload } from "../payload-builders.server";
import type { CourierProvider, IssuedAwb } from "./types";
import { GlsClient } from "./gls/client.server";
import { buildGlsRequest } from "./gls/request";
import { storedGlsPdf } from "./gls/response";
export class GlsProvider implements CourierProvider {
  readonly trackingCompany = "GLS";
  constructor(private readonly settings: ShopSettings) {}
  private client() {
    return new GlsClient(
      this.settings.glsUsername || "",
      this.settings.glsPassword || "",
      this.settings.glsEnvironment,
    );
  }
  async prepare(order: ShopifyOrderPayload) {
    if (!this.settings.glsEnabled)
      throw new Error("GLS integration is disabled.");
    if (!this.settings.glsUsername?.trim() || !this.settings.glsPassword)
      throw new Error("GLS API username and password are required.");
    if (!["prod", "demo"].includes(this.settings.glsEnvironment))
      throw new Error("Invalid GLS environment.");
    const requestPayload = buildGlsRequest(order, this.settings);
    return [
      { requestPayload, create: () => this.client().create(requestPayload) },
    ];
  }
  canRetryCreation() {
    return false;
  }
  hasInitialTracking() {
    return true;
  }
  getTracking(awb: IssuedAwb) {
    return this.client().tracking(awb.awbCode);
  }
  async getLabel(awb: IssuedAwb) {
    return {
      filename: `gls-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: storedGlsPdf(awb.responsePayload),
    };
  }
}
