import { readRouting, resolveCourierPlan } from "../lib/courier-routing";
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
  claimCreation,
  releasePreparation,
  startAttempt,
  markAttemptUncertain,
  saveCreatedAttempt,
  updateAwb,
} from "./awb/repository.server";
import { extractTrackingStatus, mergeResponsePayload } from "./awb/response";
import { writeTrackingIfPossible } from "./awb/shopify-tracking.server";

export async function generateAwbForRecord(input: {
  shop: string;
  orderId: string;
  trigger: "manual" | "auto";
  admin?: AdminGraphql;
}) {
  const { shop, orderId } = input;
  await claimCreation(shop, orderId);
  let attemptId: string | null = null;
  try {
    const awb = await findAwbForOrder(shop, orderId);
    const orderPayload = awb.orderPayload || awb.requestPayload;
    if (!orderPayload)
      throw new Error(
        "Order payload is missing. Re-sync the order before AWB generation.",
      );
    const order = JSON.parse(orderPayload) as ShopifyOrderPayload;
    if (!supportsCourier(awb.courier))
      throw new Error(
        "Order shipping method is not supported by Bookurier Courier.",
      );
    const settings = await prisma.shopSettings.findUniqueOrThrow({
      where: { shop },
    });
    const plan =
      awb.courier === "sameday_locker"
        ? [awb.courier]
        : resolveCourierPlan(readRouting(settings), order.shipping_address);
    const courier = plan[0];
    const provider = createCourierProvider(courier, settings);
    const attempts = await provider.prepare(order, awb.lockerId);
    // Only the first service is used until a documented refusal classifier can prove absence.
    const attempt = attempts[Symbol.iterator]().next().value;
    if (!attempt) throw new Error("No AWB service is available.");
    attemptId = await startAttempt(
      shop,
      orderId,
      courier,
      attempt.requestPayload,
      input.trigger,
      plan,
    );
    const result: CreatedAwb = await attempt.create();
    if (!result.awbCode)
      throw new Error("Courier did not return an AWB number.");
    const saved = await saveCreatedAttempt(shop, orderId, attemptId, result);

    let trackingResponse: ApiPayload | null = null;
    let providerStatus = "AWB created";
    if (provider.hasInitialTracking()) {
      try {
        trackingResponse = await provider.getTracking({
          awbCode: result.awbCode,
          responsePayload: saved.responsePayload,
        });
        providerStatus =
          extractTrackingStatus(trackingResponse) || providerStatus;
      } catch {
        /* Creation is already durable; tracking can be refreshed separately. */
      }
    }
    const fulfillment = await writeTrackingIfPossible({
      admin: input.admin,
      orderId,
      awbCode: result.awbCode,
      company: provider.trackingCompany,
    });
    return updateAwb(shop, orderId, {
      status: providerStatus,
      responsePayload: JSON.stringify({
        create: result.response,
        tracking: trackingResponse,
        fulfillment,
      }),
    });
  } catch (error) {
    if (attemptId) {
      // Conditional update cannot turn an already persisted success back into uncertainty.
      await markAttemptUncertain(shop, orderId, attemptId);
    } else {
      await releasePreparation(shop, orderId, error);
    }
    throw error;
  }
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
