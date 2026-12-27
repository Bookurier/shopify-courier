import type { ShopSettings } from "@prisma/client";
import { normalizeLocality } from "../../lib/courier-routing";
import type { ShopifyOrderPayload } from "../payload-builders.server";
import type { CourierProvider, IssuedAwb } from "./types";
import { DragonClient } from "./dragon/client.server";
import { buildDragonRequest } from "./dragon/request";
export class DragonProvider implements CourierProvider {
  readonly trackingCompany = "Dragon Star Curier";
  private readonly client: DragonClient;
  constructor(private readonly settings: ShopSettings) {
    this.client = new DragonClient(settings.dragonApiKey || "");
  }
  async prepare(order: ShopifyOrderPayload) {
    if (!this.settings.dragonEnabled)
      throw new Error("Dragon integration is disabled.");
    const requestPayload = buildDragonRequest(order, this.settings);
    const county = this.match(
      await this.client.list("/counties"),
      requestPayload.recipientCounty,
      "county",
    );
    const city = this.match(
      await this.client.list(
        `/counties/${encodeURIComponent(county)}/localities`,
      ),
      requestPayload.recipientCity,
      "locality",
    );
    requestPayload.recipientCounty = county;
    requestPayload.recipientCity = city;
    if (requestPayload.pcId) {
      const branches = await this.client.list("/branches");
      if (
        !branches.some(
          (row) =>
            row &&
            typeof row === "object" &&
            Number((row as { branchId?: unknown }).branchId) ===
              requestPayload.pcId,
        )
      )
        throw new Error(
          "Dragon sender branch does not belong to this account.",
        );
    }
    return [
      { requestPayload, create: () => this.client.create(requestPayload) },
    ];
  }
  private match(rows: unknown[], name: string, field: string) {
    const matches = rows.filter(
      (item): item is string =>
        typeof item === "string" &&
        normalizeLocality(item) === normalizeLocality(name),
    );
    if (matches.length !== 1)
      throw new Error(
        `Dragon ${field} could not be uniquely matched. Check the configuration and delivery address.`,
      );
    return matches[0];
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
      filename: `dragon-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: await this.client.label(awb.awbCode),
    };
  }
}
