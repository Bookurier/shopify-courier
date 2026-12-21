import type { FanShipmentRequest } from "./request";
type Payload = Record<string, unknown>;
export class FanApiError extends Error {
  constructor(
    message: string,
    public readonly payload?: Payload,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "FanApiError";
  }
}
export class FanClient {
  private token = "";
  private expiresAt = 0;
  constructor(
    private readonly username: string,
    private readonly password: string,
    private readonly clientId: number,
  ) {}
  private redact(value: unknown): unknown {
    if (typeof value === "string") {
      for (const secret of [this.username, this.password, this.token])
        if (secret) value = (value as string).split(secret).join("[redacted]");
      return value;
    }
    if (Array.isArray(value)) return value.map((item) => this.redact(item));
    if (value && typeof value === "object")
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => [
          key,
          /^(username|password|token|authorization)$/i.test(key)
            ? "[redacted]"
            : this.redact(item),
        ]),
      );
    return value;
  }
  private async authenticate() {
    if (
      !this.username.trim() ||
      !this.password ||
      !Number.isInteger(this.clientId) ||
      this.clientId <= 0
    )
      throw new FanApiError(
        "FAN Courier credentials and client ID are required.",
      );
    const response = await fetch("https://api.fancourier.ro/login", {
      method: "POST",
      body: new URLSearchParams({
        username: this.username,
        password: this.password,
      }),
      signal: AbortSignal.timeout(30000),
    });
    let data;
    try {
      data = await response.json();
    } catch {
      throw new FanApiError("FAN Courier authentication failed.");
    }
    if (
      !response.ok ||
      data?.status !== "success" ||
      typeof data?.data?.token !== "string" ||
      !data.data.token
    )
      throw new FanApiError("FAN Courier authentication failed.");
    this.token = data.data.token;
    this.expiresAt = Date.parse(data.data.expiresAt) || Date.now() + 300000;
  }
  private async request(
    method: string,
    endpoint: string,
    query: Record<string, string> = {},
    payload?: Payload,
  ) {
    if (!this.token || this.expiresAt <= Date.now() + 60000)
      await this.authenticate();
    const search = new URLSearchParams(query).toString();
    const response = await fetch(
      `https://api.fancourier.ro${endpoint}${search ? "?" + search : ""}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(payload ? { "Content-Type": "application/json" } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
        signal: AbortSignal.timeout(60000),
      },
    );
    // Never automatically replay a creation request after an authentication error.
    if (response.status === 401) this.expiresAt = 0;
    return response;
  }
  private async decode(response: Response): Promise<Payload> {
    let data: unknown;
    try {
      data = this.redact(await response.json());
    } catch {
      throw new FanApiError(
        "FAN Courier returned invalid JSON.",
        undefined,
        response.status,
      );
    }
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new FanApiError("FAN Courier returned an invalid response.");
    const result = data as Payload;
    if (!response.ok || (result.status && result.status !== "success"))
      throw new FanApiError(
        typeof result.message === "string"
          ? `FAN Courier: ${result.message}`
          : `FAN Courier HTTP ${response.status}.`,
        result,
        response.status,
      );
    return result;
  }
  async list(endpoint: string, query: Record<string, string> = {}) {
    const result = await this.decode(
      await this.request("GET", endpoint, query),
    );
    if (!Array.isArray(result.data))
      throw new FanApiError("FAN Courier response is missing its data list.");
    return result.data as Payload[];
  }
  async create(payload: FanShipmentRequest) {
    const response = await this.decode(
      await this.request(
        "POST",
        "/intern-awb",
        {},
        { clientId: this.clientId, shipments: [payload] },
      ),
    );
    const rows = response.response;
    if (
      !Array.isArray(rows) ||
      rows.length !== 1 ||
      (rows[0]?.errors && Object.keys(rows[0].errors).length)
    )
      throw new FanApiError(
        "FAN Courier AWB response is incomplete or contains errors.",
        response,
      );
    const id = rows[0]?.awbNumber;
    const awbCode =
      typeof id === "string" || typeof id === "number" ? String(id).trim() : "";
    if (!awbCode)
      throw new FanApiError("FAN Courier AWB number is missing.", response);
    return { awbCode, response };
  }
  async label(awbCode: string) {
    const response = await this.request("GET", "/awb/label", {
      clientId: String(this.clientId),
      "awbs[0]": awbCode,
      pdf: "1",
      format: "A4",
      language: "ro",
    });
    const body = Buffer.from(await response.arrayBuffer());
    if (response.ok && body.subarray(0, 5).toString() === "%PDF-") return body;
    await this.decode(new Response(body, { status: response.status }));
    throw new FanApiError("FAN Courier did not return a PDF label.");
  }
  async tracking(awbCode: string) {
    const rows = await this.list("/reports/awb/tracking", {
      clientId: String(this.clientId),
      "awb[0]": awbCode,
      language: "ro",
    });
    const row = rows.find((item) => String(item.awbNumber) === awbCode);
    if (!row)
      throw new FanApiError(
        "FAN Courier tracking response does not match the requested AWB.",
      );
    const events = Array.isArray(row.events)
      ? [...row.events].sort((a, b) =>
          String(a.date || "").localeCompare(String(b.date || "")),
        )
      : [];
    const last = events.at(-1);
    const status = last?.name || row.message;
    return { data: rows, status: typeof status === "string" ? status : "" };
  }
}
