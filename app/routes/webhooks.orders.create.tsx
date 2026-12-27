import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { generateAwbForRecord } from "../services/awb.server";
import {
  recordOrderValidation,
  resolveOrderId,
  shouldAutoGenerateAwb,
  validateOrderForAwb,
  type ShopifyOrderLike,
} from "../services/order.server";
import { getOrCreateSettings } from "../services/settings.server";
import { PANEL_STATUS_PENDING } from "../lib/bookurier.constants";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { payload, topic, shop, webhookId, admin } =
    await authenticate.webhook(request);
  const order = payload as ShopifyOrderLike;
  const orderId = resolveOrderId(order);

  const existing = webhookId
    ? await prisma.webhookReceipt.findUnique({
        where: {
          shop_topic_webhookId: {
            shop,
            topic,
            webhookId,
          },
        },
      })
    : null;

  if (existing) {
    return new Response();
  }

  try {
    const settings = await getOrCreateSettings(shop);
    const validation = await validateOrderForAwb(shop, order);
    const awb = await recordOrderValidation(shop, order, validation);

    if (validation.missingLocker && admin && orderId.startsWith("gid://")) {
      await admin.graphql(
        `#graphql
        mutation BookurierTagMissingLocker($id: ID!, $tags: [String!]!) {
          tagsAdd(id: $id, tags: $tags) {
            userErrors {
              field
              message
            }
          }
        }`,
        {
          variables: {
            id: orderId,
            tags: ["bookurier-pickup-point-missing"],
          },
        },
      );
    }

    if (
      shouldAutoGenerateAwb(settings, order) &&
      awb &&
      !awb.awbCode &&
      awb.panelStatus === PANEL_STATUS_PENDING &&
      !validation.missingLocker &&
      validation.courier !== "unsupported"
    ) {
      await generateAwbForRecord({
        shop,
        orderId,
        trigger: "auto",
        admin,
      });
    }

    await saveReceipt({
      shop,
      topic,
      webhookId,
      resourceId: orderId,
      payloadHash: String(JSON.stringify(payload).length),
      status: "processed",
    });
  } catch (error) {
    await saveReceipt({
      shop,
      topic,
      webhookId,
      resourceId: orderId,
      payloadHash: String(JSON.stringify(payload).length),
      status: "error",
      errorMessage:
        error instanceof Error ? error.message : "Order validation failed.",
    });
  }

  return new Response();
};

async function saveReceipt(data: {
  shop: string;
  topic: string;
  webhookId?: string | null;
  resourceId: string;
  payloadHash: string;
  status: string;
  errorMessage?: string;
}) {
  if (data.webhookId) {
    return prisma.webhookReceipt.upsert({
      where: {
        shop_topic_webhookId: {
          shop: data.shop,
          topic: data.topic,
          webhookId: data.webhookId,
        },
      },
      create: data,
      update: {},
    });
  }
  return prisma.webhookReceipt.create({ data });
}
