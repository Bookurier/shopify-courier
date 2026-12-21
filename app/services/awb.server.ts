import {
  creationFailureKind,
  courierErrorMessage,
  redactCourierValue,
} from "./couriers/failure";
import {
  readRouting,
  resolveCourierPlan,
  validateCourierList,
} from "../lib/courier-routing";
import prisma from "../db.server";
import {
  assertOrderCanShip,
  type ShopifyOrderPayload,
} from "./payload-builders.server";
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
  beginPreparation,
  finishFailure,
  releasePreparation,
  startAttempt,
  saveCreatedAttempt,
  saveAwbResponsePart,
} from "./awb/repository.server";
import { extractTrackingStatus } from "./awb/response";
import { writeTrackingIfPossible } from "./awb/shopify-tracking.server";

export async function generateAwbForRecord(input: {
  shop: string;
  orderId: string;
  trigger: "manual" | "auto";
  admin?: AdminGraphql;
}) {
  const { shop, orderId } = input;
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  const claimToken = await claimCreation(shop, orderId, input.trigger);
  try {
    const awb = await findAwbForOrder(shop, orderId);
    const orderPayload = awb.orderPayload || awb.requestPayload;
    if (!orderPayload)
      throw new Error(
        "Order payload is missing. Re-sync before AWB generation.",
      );
    const order = JSON.parse(orderPayload) as ShopifyOrderPayload;
    assertOrderCanShip(order);
    if (!supportsCourier(awb.courier))
      throw new Error("Order shipping method is not supported.");
    const plan =
      awb.courier === "sameday_locker"
        ? [awb.courier]
        : awb.courierPlan
          ? validateCourierList(JSON.parse(awb.courierPlan))
          : resolveCourierPlan(readRouting(settings), order.shipping_address);
    for (const courier of plan) {
      const attemptId = await beginPreparation(
        shop,
        orderId,
        claimToken,
        courier,
        input.trigger,
        plan,
      );
      const provider = createCourierProvider(courier, settings);
      let attempt;
      try {
        const candidates = await provider.prepare(order, awb.lockerId);
        attempt = candidates[Symbol.iterator]().next().value;
        if (!attempt) throw new Error("No AWB service is available.");
      } catch (error) {
        const message = courierErrorMessage(error, settings);
        const kind =
          creationFailureKind(error) === "refused" ? "refused" : "invalid_data";
        await finishFailure(
          shop,
          orderId,
          claimToken,
          attemptId,
          kind,
          message,
          true,
        );
        if (kind === "refused") continue;
        throw new Error(message);
      }
      await startAttempt(
        shop,
        orderId,
        claimToken,
        attemptId,
        attempt.requestPayload,
        input.trigger,
      );
      let result: CreatedAwb;
      try {
        result = await attempt.create();
        if (!result.awbCode)
          throw new Error("Courier did not return an AWB number.");
        result = {
          ...result,
          response: redactCourierValue(result.response, settings) as ApiPayload,
        };
      } catch (error) {
        const kind = creationFailureKind(error);
        const message =
          courierErrorMessage(error, settings) +
          (kind === "uncertain"
            ? " Verify with the courier before another attempt."
            : "");
        await finishFailure(
          shop,
          orderId,
          claimToken,
          attemptId,
          kind,
          message,
          false,
          {
            response: redactCourierValue(
              (error as { payload?: unknown })?.payload,
              settings,
            ),
          },
        );
        if (kind === "refused") continue;
        throw new Error(message);
      }
      // Persistence failures after emission must never trigger another courier.
      let saved;
      try {
        saved = await saveCreatedAttempt(
          shop,
          orderId,
          claimToken,
          attemptId,
          result,
        );
      } catch {
        await finishFailure(
          shop,
          orderId,
          claimToken,
          attemptId,
          "uncertain",
          "AWB issued but could not be saved. Check the courier before retrying.",
          false,
          { awbCode: result.awbCode, response: result.response },
        );
        throw new Error(
          "AWB issued but could not be saved. Check the courier before retrying.",
        );
      }
      let trackingResponse: ApiPayload | null = null;
      let providerStatus = "AWB created";
      if (provider.hasInitialTracking())
        try {
          trackingResponse = redactCourierValue(
            await provider.getTracking({
              awbCode: result.awbCode,
              responsePayload: saved.responsePayload,
            }),
            settings,
          ) as ApiPayload;
          providerStatus =
            extractTrackingStatus(trackingResponse) || providerStatus;
        } catch {
          /* Issuance is durable; tracking can be refreshed separately. */
        }
      const fulfillment = await writeTrackingIfPossible({
        admin: input.admin,
        orderId,
        awbCode: result.awbCode,
        company: provider.trackingCompany,
      });
      if (trackingResponse)
        await saveAwbResponsePart(
          shop,
          saved.id,
          "tracking",
          trackingResponse,
          providerStatus,
        );
      return saveAwbResponsePart(
        shop,
        saved.id,
        "fulfillment",
        redactCourierValue(fulfillment, settings) as ApiPayload,
      );
    }
    throw new Error(
      "All configured couriers refused this shipment. Review the attempt history.",
    );
  } catch (error) {
    const message = courierErrorMessage(error, settings);
    // Owner fencing prevents an old preparation from releasing a newer claim.
    await releasePreparation(shop, orderId, claimToken, message);
    throw new Error(message);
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
  let trackingResponse: ApiPayload;
  try {
    trackingResponse = redactCourierValue(
      await provider.getTracking({
        awbCode: awb.awbCode,
        responsePayload: awb.responsePayload,
      }),
      settings,
    ) as ApiPayload;
  } catch (error) {
    throw new Error(courierErrorMessage(error, settings));
  }
  return saveAwbResponsePart(
    shop,
    awb.id,
    "tracking",
    trackingResponse,
    extractTrackingStatus(trackingResponse) || awb.status,
  );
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
  try {
    return await provider.getLabel({
      awbCode: awb.awbCode,
      responsePayload: awb.responsePayload,
    });
  } catch (error) {
    throw new Error(courierErrorMessage(error, settings));
  }
}

export async function retryTrackingForRecord(
  shop: string,
  awbId: string,
  admin: AdminGraphql,
) {
  const awb = await findAwbById(shop, awbId);
  if (!awb.awbCode || awb.creationState !== "created")
    throw new Error(
      "An existing confirmed AWB is required. Tracking retry does not create an AWB.",
    );
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });
  const provider = createCourierProvider(awb.courier, settings);
  const result = await writeTrackingIfPossible({
    admin,
    orderId: awb.orderId,
    awbCode: awb.awbCode,
    company: provider.trackingCompany,
  });
  return saveAwbResponsePart(
    shop,
    awbId,
    "fulfillment",
    redactCourierValue(result, settings) as ApiPayload,
  );
}
