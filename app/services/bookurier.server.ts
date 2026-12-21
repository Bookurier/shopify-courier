import { parseAwbCode } from "./couriers/awb-code";
import { BOOKURIER_API_BASE_URL } from "../lib/bookurier.constants";

export class BookurierApiError extends Error {
  constructor(
    message: string,
    public status?: number,
    public payload?: unknown,
  ) {
    super(message);
    this.name = "BookurierApiError";
  }
}

export class BookurierClient {
  private readonly baseUrl: string;

  constructor(
    private readonly username: string,
    private readonly password: string,
    private readonly apiKey = "",
    baseUrl = BOOKURIER_API_BASE_URL,
  ) {
    this.baseUrl = baseUrl.replace(/\/?$/, "/");
  }

  isConfigured() {
    return this.username.trim() !== "" && this.password.trim() !== "";
  }

  hasTrackingConfiguration() {
    return this.apiKey.trim() !== "";
  }

  async createAwb(payload: Record<string, unknown>) {
    this.assertConfigured();

    const response = await this.requestJson<Record<string, unknown>>(
      "POST",
      "add_cmds.php",
      {
        user: this.username,
        pwd: this.password,
        data: [payload],
      },
    );

    if (String(response.status || "").toLowerCase() !== "success") {
      throw new BookurierApiError(
        extractApiMessage(response, "Bookurier create AWB failed."),
        undefined,
        response,
      );
    }

    return response;
  }

  async printAwbs(awbCodes: string[], format = "pdf", mode = "m", page = 0) {
    this.assertConfigured();

    const response = await this.request("POST", "print_awbs.php", {
      user: this.username,
      pwd: this.password,
      format,
      mode,
      page,
      data: awbCodes,
    });

    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.subarray(0, 5).toString() === "%PDF-") return bytes;
    const text = bytes.toString("utf8");
    if (text.trim().startsWith("{")) {
      const payload = JSON.parse(text) as Record<string, unknown>;
      if (String(payload.status || "").toLowerCase() === "error") {
        throw new BookurierApiError(
          extractApiMessage(payload, "Bookurier print AWB failed."),
          response.status,
          payload,
        );
      }
    }

    throw new BookurierApiError("Bookurier did not return a PDF label.");
  }

  async getAwbHistory(awbCode: string) {
    if (!this.hasTrackingConfiguration()) {
      throw new BookurierApiError("Bookurier API key is missing.");
    }

    if (!awbCode.trim()) {
      throw new BookurierApiError("Bookurier AWB code is missing.");
    }

    const params = new URLSearchParams({
      key: this.apiKey,
      awb: awbCode,
    });

    const data = await this.requestJson<Record<string, unknown>>(
      "GET",
      `awb_history.php?${params.toString()}`,
    );

    if (String(data.status || "").toLowerCase() !== "success") {
      throw new BookurierApiError(
        extractApiMessage(data, "Bookurier AWB history request failed."),
        undefined,
        data,
      );
    }

    return data;
  }

  private async requestJson<T>(
    method: string,
    endpoint: string,
    payload?: Record<string, unknown>,
  ) {
    const response = await this.request(method, endpoint, payload);
    const text = await response.text();

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new BookurierApiError(
        `Bookurier endpoint ${endpoint.split("?")[0]} did not return valid JSON.`,
        response.status,
        text,
      );
    }
  }

  private async request(
    method: string,
    endpoint: string,
    payload?: Record<string, unknown>,
  ) {
    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      method,
      signal: AbortSignal.timeout(60000),
      headers: payload ? { "Content-Type": "application/json" } : undefined,
      body: payload ? JSON.stringify(payload) : undefined,
    });

    if (!response.ok) {
      throw new BookurierApiError(
        `Bookurier endpoint ${endpoint.split("?")[0]} returned HTTP ${response.status}.`,
        response.status,
        await response.text(),
      );
    }

    return response;
  }

  private assertConfigured() {
    if (!this.isConfigured()) {
      throw new BookurierApiError("Bookurier username or password is missing.");
    }
  }
}

export function extractBookurierAwbCode(response: Record<string, unknown>) {
  const data = response.data;

  return Array.isArray(data) && data.length === 1 ? parseAwbCode(data[0]) : "";
}

function extractApiMessage(payload: Record<string, unknown>, fallback: string) {
  const message = String(payload.message || "").trim();
  return message || fallback;
}
