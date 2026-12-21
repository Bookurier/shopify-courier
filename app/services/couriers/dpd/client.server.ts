import type { DpdShipmentRequest } from "./request";
export type DpdResponse = Record<string, unknown>;
export class DpdApiError extends Error {
  constructor(
    message: string,
    public readonly payload?: DpdResponse,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "DpdApiError";
  }
}
export class DpdClient {
  constructor(
    private readonly username: string,
    private readonly password: string,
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
  private async request(endpoint: string, payload: DpdResponse) {
    if (!this.username.trim() || !this.password)
      throw new DpdApiError("DPD API credentials are missing.");
    return fetch(`https://api.dpd.ro/v1${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...payload,
        userName: this.username,
        password: this.password,
        language: payload.language || "EN",
      }),
      signal: AbortSignal.timeout(60000),
    });
  }
  private async decode(response: Response): Promise<DpdResponse> {
    let data: unknown;
    try {
      data = this.redact(await response.json());
    } catch {
      throw new DpdApiError(
        "DPD returned an invalid JSON response.",
        undefined,
        response.status,
      );
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new DpdApiError(
        "DPD returned an invalid response.",
        undefined,
        response.status,
      );
    const result = data as DpdResponse;
    this.checkError(result);
    if (!response.ok)
      throw new DpdApiError(
        `DPD HTTP ${response.status}.`,
        result,
        response.status,
      );
    return result;
  }
  private checkError(data: DpdResponse) {
    if (data.error) {
      const error = data.error as { message?: unknown };
      throw new DpdApiError(
        typeof error.message === "string"
          ? `DPD: ${error.message}`
          : "DPD request failed.",
        data,
      );
    }
  }
  private async json(endpoint: string, payload: DpdResponse = {}) {
    return this.decode(await this.request(endpoint, payload));
  }
  async services() {
    const data = await this.json("/services");
    if (!Array.isArray(data.services))
      throw new DpdApiError("DPD service list is missing.");
    return data.services as DpdResponse[];
  }
  async sites(city: string) {
    const data = await this.json("/location/site", {
      countryId: 642,
      name: city,
      language: "RO",
    });
    if (!Array.isArray(data.sites))
      throw new DpdApiError("DPD locality list is missing.");
    return data.sites as DpdResponse[];
  }
  async create(payload: DpdShipmentRequest) {
    const response = await this.json("/shipment", payload);
    const awbCode =
      typeof response.id === "string" || typeof response.id === "number"
        ? String(response.id).trim()
        : "";
    if (!awbCode)
      throw new DpdApiError("DPD shipment number is missing.", response);
    return { awbCode, response };
  }
  async label(awbCode: string) {
    const response = await this.request("/print", {
      format: "pdf",
      paperSize: "A4",
      parcels: [{ parcel: { id: awbCode } }],
    });
    const body = Buffer.from(await response.arrayBuffer());
    if (response.ok && body.subarray(0, 5).toString() === "%PDF-") return body;
    await this.decode(new Response(body, { status: response.status }));
    throw new DpdApiError("DPD did not return a PDF label.");
  }
  async tracking(awbCode: string) {
    const response = await this.json("/track", {
      parcels: [{ id: awbCode }],
      lastOperationOnly: true,
    });
    const parcel = Array.isArray(response.parcels)
      ? (response.parcels[0] as DpdResponse)
      : null;
    if (!parcel) throw new DpdApiError("DPD tracking parcel is missing.");
    this.checkError(parcel);
    if (String(parcel.parcelId) !== awbCode)
      throw new DpdApiError(
        "DPD tracking response does not match the requested parcel.",
      );
    const last = Array.isArray(parcel.operations)
      ? parcel.operations.at(-1)
      : null;
    return {
      ...response,
      status: typeof last?.description === "string" ? last.description : "",
    };
  }
}
