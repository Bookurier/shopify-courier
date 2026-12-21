import { CourierFailure } from "./failure";
import type { ShopSettings } from "@prisma/client";
import { normalizeLocality } from "../../lib/courier-routing";
import type { ShopifyOrderPayload } from "../payload-builders.server";
import { FanClient } from "./fan/client.server";
import { buildFanRequest } from "./fan/request";
import type { CourierProvider, IssuedAwb } from "./types";
export class FanProvider implements CourierProvider {
  readonly trackingCompany = "FAN Courier";
  private readonly client: FanClient;
  constructor(private readonly settings: ShopSettings) {
    this.client = new FanClient(
      settings.fanUsername || "",
      settings.fanPassword || "",
      Number(settings.fanClientId),
    );
  }
  async prepare(order: ShopifyOrderPayload) {
    if (!this.settings.fanEnabled)
      throw new Error("FAN Courier integration is disabled.");
    const requestPayload = buildFanRequest(order, this.settings);
    const county = this.match(
      await this.client.list("/reports/counties"),
      requestPayload.recipient.address.county,
      "county",
    );
    const locality = this.match(
      await this.client.list("/reports/localities", { county }),
      requestPayload.recipient.address.locality,
      "locality",
    );
    const service = this.match(
      await this.client.list("/reports/services"),
      requestPayload.info.service,
      "service",
    );
    Object.assign(requestPayload.recipient.address, { county, locality });
    requestPayload.info.service = service;
    return [
      { requestPayload, create: () => this.client.create(requestPayload) },
    ];
  }
  private match(rows: Record<string, unknown>[], name: string, field: string) {
    if (rows.some((row) => !row || typeof row.name !== "string" || !row.name))
      throw new Error("FAN Courier returned an incomplete catalogue.");
    const matches = rows
      .map((row) => String(row.name || ""))
      .filter(
        (candidate) => normalizeLocality(candidate) === normalizeLocality(name),
      );
    if (!matches.length && field === "service")
      throw new CourierFailure(
        "FAN Courier service is not available on this account.",
        "refused",
      );
    if (matches.length !== 1)
      throw new Error(
        `FAN Courier ${field} could not be uniquely matched. Check the configuration and delivery address.`,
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
      filename: `fan-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: await this.client.label(awb.awbCode),
    };
  }
}
