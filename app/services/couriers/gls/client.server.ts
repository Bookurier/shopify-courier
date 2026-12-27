import { createHash } from "node:crypto";
import type { GlsShipmentRequest } from "./request";
import { parseGlsCreation } from "./response";
export class GlsApiError extends Error {
  constructor(
    message: string,
    public readonly payload?: Record<string, unknown>,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "GlsApiError";
  }
}
export class GlsClient {
  constructor(
    private readonly username: string,
    private readonly password: string,
    private readonly environment: string,
  ) {}
  private redact(value: unknown): unknown {
    if (typeof value === "string") {
      for (const secret of [this.username, this.password])
        if (secret) value = (value as string).split(secret).join("[redacted]");
      return value;
    }
    if (Array.isArray(value)) return value.map((item) => this.redact(item));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          /^(username|password)$/i.test(key) ? "[redacted]" : this.redact(item),
        ]),
      );
    return value;
  }
  private async request(endpoint: string, payload: Record<string, unknown>) {
    if (!this.username.trim() || !this.password)
      throw new GlsApiError("GLS API username and password are required.");
    if (!["prod", "demo"].includes(this.environment))
      throw new GlsApiError("Invalid GLS environment.");
    const base =
      this.environment === "demo"
        ? "https://api.test.mygls.ro/ParcelService.svc/json/"
        : "https://api.mygls.ro/ParcelService.svc/json/";
    const response = await fetch(base + endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        Username: this.username,
        Password: Array.from(
          createHash("sha512").update(this.password, "utf8").digest(),
        ),
      }),
      signal: AbortSignal.timeout(60000),
    });
    let decoded: unknown;
    try {
      decoded = this.redact(await response.json());
    } catch {
      throw new GlsApiError(
        "GLS returned invalid JSON.",
        undefined,
        response.status,
      );
    }
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded))
      throw new GlsApiError("GLS returned an invalid response.");
    const data = decoded as Record<string, unknown>;
    if (!response.ok)
      throw new GlsApiError(
        `GLS HTTP ${response.status}.`,
        data,
        response.status,
      );
    return data;
  }
  async create(payload: GlsShipmentRequest) {
    return parseGlsCreation(await this.request("PrintLabels", payload));
  }
  async tracking(awbCode: string) {
    if (
      !/^[1-9][0-9]*$/.test(awbCode) ||
      !Number.isSafeInteger(Number(awbCode))
    )
      throw new GlsApiError("Invalid GLS parcel number.");
    const response = await this.request("GetParcelStatuses", {
      ParcelNumber: Number(awbCode),
      ReturnPOD: false,
      LanguageIsoCode: "RO",
    });
    if (
      Array.isArray(response.GetParcelStatusErrors) &&
      response.GetParcelStatusErrors.length
    )
      throw new GlsApiError(
        "GLS parcel status could not be retrieved.",
        response,
      );
    if (String(response.ParcelNumber) !== awbCode)
      throw new GlsApiError(
        "GLS tracking parcel number does not match.",
        response,
      );
    let latest = -Infinity,
      status = "";
    for (const event of Array.isArray(response.ParcelStatusList)
      ? response.ParcelStatusList
      : []) {
      const match = String(event.StatusDate || "").match(
        /^\/Date\((-?[0-9]+)(?:[+-][0-9]{4})?\)\/$/,
      );
      if (match && Number(match[1]) >= latest) {
        latest = Number(match[1]);
        status =
          typeof event.StatusDescription === "string"
            ? event.StatusDescription
            : "";
      }
    }
    return { ...response, status };
  }
}
