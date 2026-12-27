import type { ShopifyOrderPayload } from "../payload-builders.server";

export type ApiPayload = Record<string, unknown>;

export type CreatedAwb = {
  awbCode: string;
  response: ApiPayload;
  lockerId?: string;
  labelUrl?: string | null;
};

export type IssuedAwb = {
  awbCode: string;
  responsePayload: string | null;
};

export type AwbLabel = {
  filename: string;
  contentType: string;
  body: Buffer<ArrayBuffer>;
};

// Preparing an attempt does not issue an AWB. The service persists it before create().
export type AwbCreationAttempt = {
  requestPayload: ApiPayload;
  create(): Promise<CreatedAwb>;
};

export interface CourierProvider {
  readonly trackingCompany: string;
  prepare(
    order: ShopifyOrderPayload,
    lockerId: string | null,
  ): Promise<Iterable<AwbCreationAttempt>>;
  canRetryCreation(error: unknown): boolean;
  hasInitialTracking(): boolean;
  getTracking(awb: IssuedAwb): Promise<ApiPayload>;
  getLabel(awb: IssuedAwb): Promise<AwbLabel>;
}
