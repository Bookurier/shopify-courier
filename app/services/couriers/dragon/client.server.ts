import type { DragonShipmentRequest } from "./request";
type Payload = Record<string, unknown>;
export class DragonApiError extends Error {
  constructor(
    message: string,
    public readonly payload?: Payload,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "DragonApiError";
  }
}
export class DragonClient {
  constructor(private readonly apiKey: string) {}
  private redact(value: unknown): unknown {
    if (typeof value === "string")
      return this.apiKey ? value.split(this.apiKey).join("[redacted]") : value;
    if (Array.isArray(value)) return value.map((item) => this.redact(item));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          /^(authorization|x-api-key|apikey|api_key)$/i.test(key)
            ? "[redacted]"
            : this.redact(item),
        ]),
      );
    return value;
  }
  private async request(
    method: string,
    path: string,
    payload?: Payload,
    accept = "application/json",
  ) {
    if (!this.apiKey.trim() || /[\r\n]/.test(this.apiKey))
      throw new DragonApiError("A valid Dragon API key is required.");
    return fetch("https://api.curierdragonstar.ro/v1" + path, {
      method,
      headers: {
        "X-Api-Key": this.apiKey,
        Accept: accept,
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
      signal: AbortSignal.timeout(60000),
    });
  }
  private async decode(response: Response): Promise<Payload> {
    let decoded: unknown;
    try {
      decoded = this.redact(await response.json());
    } catch {
      throw new DragonApiError(
        "Dragon returned invalid JSON.",
        undefined,
        response.status,
      );
    }
    if (!decoded || typeof decoded !== "object" || Array.isArray(decoded))
      throw new DragonApiError(
        "Dragon returned an invalid response.",
        undefined,
        response.status,
      );
    const data = decoded as Payload;
    if (!response.ok) {
      const details = [data.code, data.detail].filter(
        (x) => typeof x === "string",
      );
      throw new DragonApiError(
        `Dragon HTTP ${response.status}: ${details.join("; ") || "Request rejected."}`,
        data,
        response.status,
      );
    }
    return data;
  }
  async list(path: string): Promise<unknown[]> {
    const result = await this.decode(await this.request("GET", path));
    if (!result.data || typeof result.data !== "object")
      throw new DragonApiError("Dragon response is missing its data list.");
    return Object.values(result.data);
  }
  async create(payload: DragonShipmentRequest) {
    const response = await this.decode(
      await this.request(
        "POST",
        payload.pcId ? "/awb/branch" : "/awb",
        payload,
      ),
    );
    const id = response.awb;
    const awbCode =
      typeof id === "string" || typeof id === "number" ? String(id) : "";
    if (!/^[1-9][0-9]*$/.test(awbCode))
      throw new DragonApiError(
        "Dragon AWB number is missing. Check myDSC before retrying.",
        response,
      );
    return { awbCode, response };
  }
  async label(awbCode: string) {
    const response = await this.request(
      "GET",
      `/awb/${encodeURIComponent(awbCode)}/label`,
      undefined,
      "application/pdf",
    );
    const body = Buffer.from(await response.arrayBuffer());
    if (response.ok && body.subarray(0, 5).toString() === "%PDF-") return body;
    await this.decode(new Response(body, { status: response.status }));
    throw new DragonApiError("Dragon did not return a PDF label.");
  }
  async tracking(awbCode: string) {
    const response = await this.decode(
      await this.request(
        "GET",
        `/awb/${encodeURIComponent(awbCode)}?events=false`,
      ),
    );
    const status = response.status as
      | { descriptionRo?: unknown; description?: unknown }
      | undefined;
    const text = status?.descriptionRo || status?.description;
    return { raw: response, status: typeof text === "string" ? text : "" };
  }
}
