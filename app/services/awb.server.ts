import prisma from "../db.server";
import { PANEL_STATUS_GENERATED } from "../lib/bookurier.constants";
import type { ShopifyOrderPayload } from "./payload-builders.server";
import type { AdminGraphql } from "./shopify-admin.server";
import {
  createCourierProvider,
  supportsCourier,
} from "./couriers/factory.server";
import type { ApiPayload, CreatedAwb } from "./couriers/types";
import {
  findAwbById,
  findAwbForOrder,
  markError,
  markPending,
  updateAwb,
} from "./awb/repository.server";
import { extractTrackingStatus, mergeResponsePayload } from "./awb/response";
import { writeTrackingIfPossible } from "./awb/shopify-tracking.server";

export async function generateAwbForRecord(input: {
  shop: string;
  orderId: string;
  trigger: "manual" | "auto";
  allowExisting?: boolean;
  admin?: AdminGraphql;
}) {
  const { shop, orderId } = input;
  const awb = await findAwbForOrder(shop, orderId);
  if (awb.awbCode && !input.allowExisting) {
    throw new Error("AWB already exists for this order.");
  }
  const orderPayload = awb.orderPayload || awb.requestPayload;
  if (!orderPayload) {
    throw new Error(
      "Order payload is missing. Re-sync the order before AWB generation.",
    );
  }
  const order = JSON.parse(orderPayload) as ShopifyOrderPayload;
  if (!supportsCourier(awb.courier)) {
    throw new Error(
      "Order shipping method is not supported by Bookurier Courier.",
    );
  }

  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  const provider = createCourierProvider(awb.courier, settings);
  const attempts = await provider.prepare(order, awb.lockerId);
  let lastError: unknown = new Error("AWB could not be generated.");

  for (const attempt of attempts) {
    await markPending(
      shop,
      orderId,
      awb.courier,
      attempt.requestPayload,
      input.trigger,
    );
    let result: CreatedAwb;
    try {
      result = await attempt.create();
    } catch (error) {
      lastError = error;
      if (provider.canRetryCreation(error)) {
        continue;
      }
      break;
    }

    let trackingResponse: ApiPayload | null = null;
    let providerStatus = "AWB created";
    if (provider.hasInitialTracking()) {
      try {
        trackingResponse = await provider.getTracking({
          awbCode: result.awbCode,
          responsePayload: null,
        });
        providerStatus =
          extractTrackingStatus(trackingResponse) || providerStatus;
      } catch {
        trackingResponse = null;
      }
    }
    const fulfillment = await writeTrackingIfPossible({
      admin: input.admin,
      orderId,
      awbCode: result.awbCode,
      company: provider.trackingCompany,
    });

    // A persistence or Shopify error after creation must never trigger another AWB request.
    return updateAwb(shop, orderId, {
      awbCode: result.awbCode,
      ...(result.lockerId !== undefined ? { lockerId: result.lockerId } : {}),
      ...(result.labelUrl !== undefined ? { labelUrl: result.labelUrl } : {}),
      status: providerStatus,
      panelStatus: PANEL_STATUS_GENERATED,
      panelStatusCheckedAt: new Date(),
      errorMessage: null,
      responsePayload: JSON.stringify({
        create: result.response,
        tracking: trackingResponse,
        fulfillment,
      }),
    });
  }

  await markError(shop, orderId, awb.courier, lastError);
  throw lastError;
}

export async function refreshAwbForRecord(shop: string, awbId: string) {
  const awb = await findAwbById(shop, awbId);
  if (!awb.awbCode) {
    throw new Error("No AWB exists for this order.");
  }
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  const provider = createCourierProvider(awb.courier, settings);
  const trackingResponse = await provider.getTracking({
    awbCode: awb.awbCode,
    responsePayload: awb.responsePayload,
  });
  return updateAwb(shop, awb.orderId, {
    status: extractTrackingStatus(trackingResponse) || awb.status,
    panelStatus: PANEL_STATUS_GENERATED,
    panelStatusCheckedAt: new Date(),
    errorMessage: null,
    responsePayload: mergeResponsePayload(
      awb.responsePayload,
      "tracking",
      trackingResponse,
    ),
  });
}

export async function downloadLabelForRecord(shop: string, awbId: string) {
  const awb = await findAwbById(shop, awbId);
  if (!awb.awbCode) {
    throw new Error("No AWB exists for this order.");
  }
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  const provider = createCourierProvider(awb.courier, settings);
  return provider.getLabel({
    awbCode: awb.awbCode,
    responsePayload: awb.responsePayload,
  });
}
