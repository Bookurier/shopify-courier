import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import type { CreatedAwb } from "../couriers/types";
import { parseAwbCode } from "../couriers/awb-code";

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
function owned(shop: string, orderId: string, claimToken: string) {
  return { shop, orderId, claimToken, awbCode: null };
}
export async function claimCreation(
  shop: string,
  orderId: string,
  trigger: "manual" | "auto" = "manual",
) {
  const claimToken = randomUUID();
  const result = await prisma.courierAwb.updateMany({
    where: {
      shop,
      orderId,
      awbCode: null,
      creationState: "idle",
      ...(trigger === "auto" ? { manualRetryRequired: false } : {}),
    },
    data: {
      creationState: "preparing",
      claimToken,
      revision: { increment: 1 },
    },
  });
  if (result.count !== 1)
    throw new Error(
      "AWB already exists, requires manual retry, or a previous attempt requires verification.",
    );
  return claimToken;
}
export async function beginPreparation(
  shop: string,
  orderId: string,
  claimToken: string,
  courier: string,
  trigger: string,
  plan: string[],
) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.courierAwb.updateMany({
      where: {
        ...owned(shop, orderId, claimToken),
        creationState: "preparing",
      },
      data: {
        courier,
        courierPlan: JSON.stringify(plan),
        revision: { increment: 1 },
      },
    });
    if (result.count !== 1)
      throw new Error("AWB preparation was cancelled or replaced.");
    return (
      await tx.courierAwbAttempt.create({
        data: { shop, orderId, courier, trigger, state: "preparing" },
      })
    ).id;
  });
}
export async function releasePreparation(
  shop: string,
  orderId: string,
  claimToken: string,
  errorMessage: string,
) {
  await prisma.courierAwb.updateMany({
    where: { ...owned(shop, orderId, claimToken), creationState: "preparing" },
    data: {
      creationState: "idle",
      claimToken: null,
      manualRetryRequired: true,
      panelStatus: "error",
      errorMessage,
      revision: { increment: 1 },
    },
  });
}
export async function startAttempt(
  shop: string,
  orderId: string,
  claimToken: string,
  id: string,
  payload: Record<string, unknown>,
  trigger: string,
) {
  return prisma.$transaction(async (tx) => {
    const result = await tx.courierAwb.updateMany({
      where: {
        ...owned(shop, orderId, claimToken),
        creationState: "preparing",
      },
      data: {
        creationState: "in_progress",
        requestPayload: JSON.stringify({ trigger, create: payload }),
        panelStatus: "pending",
        errorMessage: null,
        revision: { increment: 1 },
      },
    });
    if (result.count !== 1)
      throw new Error("AWB preparation was cancelled or replaced.");
    const attempt = await tx.courierAwbAttempt.updateMany({
      where: { id, shop, orderId, state: "preparing" },
      data: { state: "pending", requestPayload: JSON.stringify(payload) },
    });
    if (attempt.count !== 1)
      throw new Error("AWB preparation is no longer available.");
  });
}
export async function finishFailure(
  shop: string,
  orderId: string,
  claimToken: string,
  id: string,
  state: "refused" | "invalid_data" | "uncertain",
  errorMessage: string,
  preparing: boolean,
  evidence: { awbCode?: string; response?: unknown } = {},
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.courierAwb.findUniqueOrThrow({
      where: { shop_orderId: { shop, orderId } },
    });
    let responsePayload: string | undefined;
    if (
      evidence.response &&
      typeof evidence.response === "object" &&
      !Array.isArray(evidence.response)
    ) {
      let previous: Record<string, unknown> = {};
      try {
        previous = JSON.parse(existing.responsePayload || "{}");
      } catch {
        /* Preserve new evidence even if legacy JSON was invalid. */
      }
      const prior =
        previous.create && typeof previous.create === "object"
          ? (previous.create as Record<string, unknown>)
          : {};
      const create = { ...prior, ...evidence.response };
      if (prior.label_pdf_base64 && !create.label_pdf_base64)
        create.label_pdf_base64 = prior.label_pdf_base64;
      responsePayload = JSON.stringify({ ...previous, create });
    }
    const result = await tx.courierAwb.updateMany({
      where: {
        ...owned(shop, orderId, claimToken),
        creationState: preparing ? "preparing" : "in_progress",
      },
      data: {
        creationState:
          state === "refused"
            ? "preparing"
            : state === "uncertain"
              ? "uncertain"
              : "idle",
        ...(state === "invalid_data" ? { claimToken: null } : {}),
        manualRetryRequired: true,
        panelStatus: "error",
        errorMessage,
        ...(responsePayload ? { responsePayload } : {}),
        revision: { increment: 1 },
      },
    });
    if (result.count !== 1)
      throw new Error("AWB creation state changed; do not retry.");
    await tx.courierAwbAttempt.updateMany({
      where: { id, shop, orderId, state: preparing ? "preparing" : "pending" },
      data: {
        state,
        errorMessage,
        ...(evidence.awbCode ? { awbCode: evidence.awbCode } : {}),
        ...(evidence.response
          ? { responsePayload: JSON.stringify(evidence.response) }
          : {}),
      },
    });
  });
}
export async function saveCreatedAttempt(
  shop: string,
  orderId: string,
  claimToken: string,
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
      where: {
        ...owned(shop, orderId, claimToken),
        creationState: "in_progress",
      },
      data: {
        creationState: "created",
        claimToken: null,
        awbCode: result.awbCode,
        ...(result.lockerId !== undefined ? { lockerId: result.lockerId } : {}),
        ...(result.labelUrl !== undefined ? { labelUrl: result.labelUrl } : {}),
        status: "AWB created",
        panelStatus: "generated",
        panelStatusCheckedAt: new Date(),
        errorMessage: null,
        responsePayload: JSON.stringify({ create: result.response }),
        revision: { increment: 1 },
      },
    });
    if (saved.count !== 1)
      throw new Error("AWB creation state changed before saving.");
    return tx.courierAwb.findUniqueOrThrow({
      where: { shop_orderId: { shop, orderId } },
    });
  });
}
export async function reconcileAwb(input: {
  shop: string;
  id: string;
  revision: number;
  action: "cancelPreparation" | "confirmExisting" | "confirmAbsent";
  awbCode?: string;
  confirmed: boolean;
  actor: string;
}) {
  if (!input.actor) throw new Error("An authenticated actor is required.");
  if (!input.confirmed)
    throw new Error("Confirm that you checked the shipment with the courier.");
  if (!Number.isSafeInteger(input.revision) || input.revision < 0)
    throw new Error("Reload this order before verification.");
  return prisma.$transaction(async (tx) => {
    const awb = await tx.courierAwb.findFirstOrThrow({
      where: { shop: input.shop, id: input.id },
    });
    if (awb.revision !== input.revision || awb.awbCode)
      throw new Error("This order changed. Reload before verification.");
    const cancelling = input.action === "cancelPreparation";
    if (awb.creationState !== (cancelling ? "preparing" : "uncertain"))
      throw new Error(
        "An active submission cannot be reconciled. Wait for its result; a crashed submission requires operational verification that its worker stopped.",
      );
    const code =
      input.action === "confirmExisting" ? parseAwbCode(input.awbCode) : "";
    if (input.action === "confirmExisting" && !code)
      throw new Error("Enter a valid existing AWB number.");
    const attempts = await tx.courierAwbAttempt.findMany({
      where: {
        shop: input.shop,
        orderId: awb.orderId,
        state: { in: ["pending", "uncertain", "preparing"] },
      },
    });
    if (attempts.some((attempt) => attempt.awbCode && attempt.awbCode !== code))
      throw new Error("The stored AWB number differs from your confirmation.");
    const result = await tx.courierAwb.updateMany({
      where: {
        id: awb.id,
        shop: input.shop,
        revision: input.revision,
        creationState: awb.creationState,
        awbCode: null,
      },
      data: {
        creationState: code ? "created" : "idle",
        claimToken: null,
        manualRetryRequired: true,
        revision: { increment: 1 },
        ...(code
          ? {
              awbCode: code,
              status: "AWB confirmed",
              panelStatus: "generated",
              errorMessage: null,
            }
          : {
              panelStatus: "error",
              errorMessage: cancelling
                ? "Preparation cancelled. Generate manually when ready."
                : "Courier absence confirmed. Generate manually when ready.",
            }),
      },
    });
    if (result.count !== 1)
      throw new Error("This order changed. Reload before verification.");
    if (attempts.length)
      await tx.courierAwbAttempt.updateMany({
        where: {
          id: { in: attempts.map((row) => row.id) },
          shop: input.shop,
          orderId: awb.orderId,
        },
        data: {
          state: code ? "confirmed" : cancelling ? "cancelled" : "absent",
          resolvedBy: input.actor,
          resolvedAt: new Date(),
          ...(code ? { awbCode: code } : {}),
        },
      });
    else
      await tx.courierAwbAttempt.create({
        data: {
          shop: input.shop,
          orderId: awb.orderId,
          courier: awb.courier,
          trigger: "reconciliation",
          resolvedBy: input.actor,
          resolvedAt: new Date(),
          state: code ? "confirmed" : "absent",
          awbCode: code || null,
          errorMessage: "Legacy result verified by merchant.",
        },
      });
    // Existing request/response payloads (including stored GLS PDF) are deliberately preserved.
    return tx.courierAwb.findFirstOrThrow({
      where: { id: awb.id, shop: input.shop },
    });
  });
}

// Compare-and-swap merges keep a concurrent refresh from dropping tracking or stored labels.
export async function saveAwbResponsePart(
  shop: string,
  id: string,
  key: "tracking" | "fulfillment",
  value: Record<string, unknown>,
  status?: string,
) {
  for (let retry = 0; retry < 5; retry++) {
    const current = await findAwbById(shop, id);
    if (!current.awbCode || current.creationState !== "created")
      throw new Error("An existing confirmed AWB is required.");
    let payload: Record<string, unknown> = {};
    try {
      const decoded = JSON.parse(current.responsePayload || "{}");
      if (decoded && typeof decoded === "object" && !Array.isArray(decoded))
        payload = decoded;
    } catch {
      throw new Error(
        "Stored AWB response is invalid. No tracking data was replaced.",
      );
    }
    const prior = payload.fulfillment as { ok?: unknown } | undefined;
    if (key === "fulfillment" && prior?.ok === true && value.ok !== true)
      return current;
    const saved = await prisma.courierAwb.updateMany({
      where: {
        id,
        shop,
        awbCode: current.awbCode,
        creationState: "created",
        responsePayload: current.responsePayload,
      },
      data: {
        responsePayload: JSON.stringify({ ...payload, [key]: value }),
        ...(status ? { status } : {}),
        panelStatus: "generated",
        panelStatusCheckedAt: new Date(),
      },
    });
    if (saved.count === 1) return findAwbById(shop, id);
  }
  throw new Error(
    "Tracking changed concurrently. Refresh the order before retrying.",
  );
}
