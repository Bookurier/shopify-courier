import type { Prisma } from "@prisma/client";
import prisma from "../../db.server";
import {
  PANEL_STATUS_ERROR,
  PANEL_STATUS_PENDING,
} from "../../lib/bookurier.constants";
import { serializeError } from "./response";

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

export async function markPending(
  shop: string,
  orderId: string,
  courier: string,
  payload: Record<string, unknown>,
  trigger: string,
) {
  await prisma.courierAwb.update({
    where: { shop_orderId: { shop, orderId } },
    data: {
      courier,
      panelStatus: PANEL_STATUS_PENDING,
      errorMessage: null,
      responsePayload: null,
      requestPayload: JSON.stringify({ trigger, create: payload }),
    },
  });
}

export async function markError(
  shop: string,
  orderId: string,
  courier: string,
  error: unknown,
) {
  await prisma.courierAwb.update({
    where: { shop_orderId: { shop, orderId } },
    data: {
      courier,
      panelStatus: PANEL_STATUS_ERROR,
      errorMessage:
        error instanceof Error ? error.message : "AWB generation failed.",
      responsePayload: JSON.stringify({
        error: serializeError(error),
      }),
    },
  });
}
