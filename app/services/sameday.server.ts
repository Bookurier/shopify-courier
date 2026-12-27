import { parseAwbCode } from "./couriers/awb-code";
import {
  SAMEDAY_API_BASE_URL_DEMO,
  SAMEDAY_API_BASE_URL_PROD,
} from "../lib/bookurier.constants";

export type SamedayEnvironment = "prod" | "demo";

export type SamedayLockerPayload = {
  lockerId?: string | number;
  name?: string;
  county?: string;
  city?: string;
  address?: string;
  postalCode?: string;
  lat?: string | number;
  long?: string | number;
  lng?: string | number;
  boxesCount?: number;
  availableBoxes?: unknown[];
  countryCode?: string;
  [key: string]: unknown;
};

export class SamedayApiError extends Error {
  constructor(
    message: string,
    public status?: number,
    public payload?: unknown,
  ) {
    super(message);
    this.name = "SamedayApiError";
  }
}

export class SamedayClient {
  private token = "";
  private tokenExpiresAt = "";
  private readonly baseUrl: string;

  constructor(
    private readonly username: string,
    private readonly password: string,
    environment: string,
  ) {
    this.baseUrl =
      environment.toLowerCase() === "demo"
        ? SAMEDAY_API_BASE_URL_DEMO
        : SAMEDAY_API_BASE_URL_PROD;
  }

  isConfigured() {
    return this.username.trim() !== "" && this.password.trim() !== "";
  }

  async authenticate(rememberMe = true) {
    this.assertConfigured();

    if (this.hasValidToken()) {
      return { token: this.token, expire_at: this.tokenExpiresAt };
    }

    const body = new URLSearchParams();
    body.set("remember_me", rememberMe ? "1" : "0");

    const data = await this.requestJson<Record<string, unknown>>(
      "POST",
      "/api/authenticate",
      {
        headers: {
          "X-AUTH-USERNAME": this.username,
          "X-AUTH-PASSWORD": this.password,
        },
        body,
      },
      false,
    );

    const token = String(data.token || "").trim();
    if (!token) {
      throw new SamedayApiError(
        extractApiMessage(
          data,
          "SameDay authentication did not return a token.",
        ),
        undefined,
        data,
      );
    }

    this.token = token;
    this.tokenExpiresAt = String(data.expire_at || "");

    return data;
  }

  async getLockers(page = 1, perPage = 500) {
    return this.requestList<SamedayLockerPayload>(
      "/api/client/lockers",
      page,
      perPage,
    );
  }

  async getPickupPoints(page = 1, perPage = 500) {
    return this.requestList<Record<string, unknown>>(
      "/api/client/pickup-points",
      page,
      perPage,
    );
  }

  async getServices(page = 1, perPage = 500) {
    return this.requestList<Record<string, unknown>>(
      "/api/client/services",
      page,
      perPage,
    );
  }

  async createAwb(payload: Record<string, unknown>) {
    const body = new URLSearchParams();
    appendFormParams(body, payload);

    return this.requestJson<Record<string, unknown>>("POST", "/api/awb", {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
    });
  }

  async getAwbStatus(awbNumber: string) {
    if (!awbNumber.trim()) {
      throw new SamedayApiError("SameDay AWB number is required for status.");
    }

    return this.requestJson<Record<string, unknown>>(
      "GET",
      `/api/client/awb/${encodeURIComponent(awbNumber)}/status`,
    );
  }

  async downloadAwbPdf(awbNumber: string, labelFormat = "A6") {
    if (!awbNumber.trim()) {
      throw new SamedayApiError(
        "SameDay AWB number is required for PDF download.",
      );
    }

    const response = await this.request(
      "GET",
      `/api/awb/download/${encodeURIComponent(awbNumber)}/${encodeURIComponent(
        labelFormat.toUpperCase(),
      )}`,
    );

    return response.arrayBuffer();
  }

  private async requestList<T>(
    endpoint: string,
    page: number,
    perPage: number,
  ) {
    const params = new URLSearchParams({
      page: String(page),
      per_page: String(perPage),
    });
    const data = await this.requestJson<unknown>(
      "GET",
      `${endpoint}?${params.toString()}`,
    );

    if (Array.isArray(data)) {
      return data as T[];
    }

    if (isRecord(data) && Array.isArray(data.data)) {
      return data.data as T[];
    }

    if (isRecord(data) && Array.isArray(data.items)) {
      return data.items as T[];
    }

    throw new SamedayApiError("SameDay returned an incomplete list response.");
  }

  private async requestJson<T>(
    method: string,
    endpoint: string,
    init: RequestInit = {},
    withToken = true,
  ) {
    const response = await this.request(method, endpoint, init, withToken);
    const text = await response.text();

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new SamedayApiError(
        `SameDay returned an invalid JSON response from ${endpoint}.`,
        response.status,
        text,
      );
    }
  }

  private async request(
    method: string,
    endpoint: string,
    init: RequestInit = {},
    withToken = true,
  ) {
    if (withToken) {
      await this.authenticate(true);
    }

    const headers = new Headers(init.headers);
    if (withToken) {
      headers.set("X-AUTH-TOKEN", this.token);
    }

    const response = await fetch(`${this.baseUrl}${endpoint}`, {
      ...init,
      method,
      signal: AbortSignal.timeout(60000),
      headers,
    });

    if (!response.ok) {
      const text = await response.text();
      let payload: unknown = text;
      try {
        payload = JSON.parse(text);
      } catch {
        // Keep raw response text.
      }

      throw new SamedayApiError(
        extractApiMessage(
          payload,
          `SameDay request failed with HTTP ${response.status}.`,
        ),
        response.status,
        payload,
      );
    }

    return response;
  }

  private hasValidToken() {
    if (!this.token) {
      return false;
    }

    if (!this.tokenExpiresAt) {
      return true;
    }

    const expiry = new Date(this.tokenExpiresAt).getTime();
    if (Number.isNaN(expiry)) {
      return true;
    }

    return expiry > Date.now() + 300_000;
  }

  private assertConfigured() {
    if (!this.isConfigured()) {
      throw new SamedayApiError("SameDay username or password is missing.");
    }
  }
}

export function extractSamedayAwbCode(response: Record<string, unknown>) {
  const nested = isRecord(response.data) ? response.data : null;
  if (
    [response.status, nested?.status].some(
      (status) =>
        typeof status === "string" && status.trim().toLowerCase() === "error",
    )
  )
    return "";
  if (response.awbNumber !== undefined) {
    const code = parseAwbCode(response.awbNumber);
    if (
      nested?.awbNumber !== undefined &&
      parseAwbCode(nested.awbNumber) !== code
    )
      return "";
    return code;
  }
  return parseAwbCode(nested?.awbNumber);
}

function extractApiMessage(payload: unknown, fallback: string) {
  if (typeof payload === "string" && payload.trim() !== "") {
    return payload;
  }

  if (!isRecord(payload)) {
    return fallback;
  }

  for (const key of ["message", "error", "errors", "detail"]) {
    const value = payload[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value;
    }
  }

  return fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function appendFormParams(body: URLSearchParams, value: unknown, prefix = "") {
  if (Array.isArray(value)) {
    value.forEach((item, index) => {
      appendFormParams(body, item, `${prefix}[${index}]`);
    });
    return;
  }

  if (isRecord(value)) {
    for (const [key, nestedValue] of Object.entries(value)) {
      const nestedPrefix = prefix ? `${prefix}[${key}]` : key;
      appendFormParams(body, nestedValue, nestedPrefix);
    }
    return;
  }

  if (!prefix) {
    return;
  }

  body.set(prefix, value === null || value === undefined ? "" : String(value));
}
