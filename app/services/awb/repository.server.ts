import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import {
  PANEL_STATUS_ERROR,
  PANEL_STATUS_PENDING,
} from "../../lib/bookurier.constants";
import type { CreatedAwb } from "../couriers/types";

export function findAwbForOrder(shop: string, orderId: string) {
  return prisma.courierAwb.findUniqueOrThrow({
    where: { shop_orderId: { shop, orderId } },
  });
}

export function findAwbById(shop: string, id: string) {
  return prisma.courierAwb.findFirstOrThrow({ where: { id, shop } });
}

export function updateAwb(
  shop: string,
  orderId: string,
  data: Prisma.CourierAwbUpdateInput,
) {
  return prisma.courierAwb.update({
    where: { shop_orderId: { shop, orderId } },
    data,
  });
}

export async function claimCreation(shop: string, orderId: string) {
  const claim = await prisma.courierAwb.updateMany({
    where: { shop, orderId, awbCode: null, creationState: "idle" },
    data: { creationState: "preparing" },
  });
  if (claim.count !== 1)
    throw new Error(
      "AWB already exists or a previous attempt is in progress or requires verification.",
    );
}

export async function releasePreparation(
  shop: string,
  orderId: string,
  error: unknown,
) {
  await prisma.courierAwb.updateMany({
    where: { shop, orderId, creationState: "preparing", awbCode: null },
    data: {
      creationState: "idle",
      panelStatus: PANEL_STATUS_ERROR,
      errorMessage:
        error instanceof Error ? error.message : "AWB preparation failed.",
    },
  });
}

export function startAttempt(
  shop: string,
  orderId: string,
  courier: string,
  payload: Record<string, unknown>,
  trigger: string,
  courierPlan: string[] = [courier],
) {
  return prisma.$transaction(async (tx) => {
    const claimed = await tx.courierAwb.updateMany({
      where: { shop, orderId, creationState: "preparing", awbCode: null },
      data: {
        creationState: "in_progress",
        courier,
        courierPlan: JSON.stringify(courierPlan),
        panelStatus: PANEL_STATUS_PENDING,
        errorMessage: null,
        requestPayload: JSON.stringify({ trigger, create: payload }),
      },
    });
    if (claimed.count !== 1)
      throw new Error("AWB creation claim is no longer available.");
    const attempt = await tx.courierAwbAttempt.create({
      data: {
        shop,
        orderId,
        courier,
        trigger,
        requestPayload: JSON.stringify(payload),
      },
    });
    return attempt.id;
  });
}

export function markAttemptUncertain(
  shop: string,
  orderId: string,
  id: string,
) {
  return prisma.$transaction(async (tx) => {
    const errorMessage =
      "AWB result is uncertain. Verify with the courier before another attempt.";
    await tx.courierAwb.updateMany({
      where: { shop, orderId, creationState: "in_progress", awbCode: null },
      data: {
        creationState: "uncertain",
        panelStatus: PANEL_STATUS_ERROR,
        errorMessage,
      },
    });
    await tx.courierAwbAttempt.updateMany({
      where: { id, shop, orderId, state: "pending" },
      data: { state: "uncertain", errorMessage },
    });
  });
}

export function saveCreatedAttempt(
  shop: string,
  orderId: string,
  id: string,
  result: CreatedAwb,
) {
  return prisma.$transaction(async (tx) => {
    const attempt = await tx.courierAwbAttempt.updateMany({
      where: { id, shop, orderId, state: "pending" },
      data: {
        state: "created",
        awbCode: result.awbCode,
        responsePayload: JSON.stringify(result.response),
      },
    });
    if (attempt.count !== 1)
      throw new Error("AWB attempt is no longer pending.");
    const saved = await tx.courierAwb.updateMany({
      where: { shop, orderId, creationState: "in_progress", awbCode: null },
      data: {
        creationState: "created",
        awbCode: result.awbCode,
        ...(result.lockerId !== undefined ? { lockerId: result.lockerId } : {}),
        ...(result.labelUrl !== undefined ? { labelUrl: result.labelUrl } : {}),
        status: "AWB created",
        panelStatus: "generated",
        panelStatusCheckedAt: new Date(),
        errorMessage: null,
        responsePayload: JSON.stringify({ create: result.response }),
      },
    });
    if (saved.count !== 1)
      throw new Error("AWB creation state changed before saving.");
    return tx.courierAwb.findUniqueOrThrow({
      where: { shop_orderId: { shop, orderId } },
    });
  });
}
