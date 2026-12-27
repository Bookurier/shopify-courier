import { CourierFailure } from "./failure";
import type { ShopSettings } from "@prisma/client";
import { normalizeLocality } from "../../lib/courier-routing";
import type { ShopifyOrderPayload } from "../payload-builders.server";
import { DpdClient } from "./dpd/client.server";
import { buildDpdRequest, dpdRecipient } from "./dpd/request";
import type { CourierProvider, IssuedAwb } from "./types";
export class DpdProvider implements CourierProvider {
  readonly trackingCompany = "DPD";
  private readonly client: DpdClient;
  constructor(private readonly settings: ShopSettings) {
    this.client = new DpdClient(
      settings.dpdUsername || "",
      settings.dpdPassword || "",
    );
  }
  async prepare(order: ShopifyOrderPayload) {
    if (!this.settings.dpdEnabled)
      throw new Error("DPD integration is disabled.");
    const recipient = dpdRecipient(order);
    const requestPayload = buildDpdRequest(order, 0, 0);
    const matches = new Set(
      (await this.client.sites(recipient.city))
        .filter(
          (site) =>
            Number(site.countryId) === 642 &&
            Number.isInteger(Number(site.id)) &&
            Number(site.id) > 0 &&
            normalizeLocality(String(site.name || "")) ===
              normalizeLocality(recipient.city) &&
            normalizeLocality(String(site.region || "")) ===
              normalizeLocality(recipient.county),
        )
        .map((site) => Number(site.id)),
    );
    if (matches.size !== 1)
      throw new Error(
        "DPD locality could not be uniquely matched to the delivery county. Check the delivery address.",
      );
    const services = await this.client.services();
    if (
      services.some(
        (item) =>
          !item ||
          typeof item.name !== "string" ||
          !item.name ||
          (typeof item.id !== "number" &&
            (typeof item.id !== "string" || !/^[0-9]+$/.test(item.id))) ||
          !Number.isSafeInteger(Number(item.id)) ||
          Number(item.id) <= 0,
      )
    )
      throw new Error("DPD returned an incomplete service list.");
    const service = services.find(
      (item) =>
        String(item.name || "")
          .trim()
          .toUpperCase() === "DPD STANDARD" &&
        Number.isInteger(Number(item.id)) &&
        Number(item.id) > 0,
    );
    if (!service)
      throw new CourierFailure(
        "DPD STANDARD is not available on this account.",
        "refused",
      );
    requestPayload.recipient.address.siteId = [...matches][0];
    requestPayload.service.serviceId = Number(service.id);
    return [
      { requestPayload, create: () => this.client.create(requestPayload) },
    ];
  }
  canRetryCreation() {
    return false;
  }
  hasInitialTracking() {
    return true;
  }
  getTracking(awb: IssuedAwb) {
    return this.client.tracking(awb.awbCode);
  }
  async getLabel(awb: IssuedAwb) {
    return {
      filename: `dpd-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: await this.client.label(awb.awbCode),
    };
  }
}
