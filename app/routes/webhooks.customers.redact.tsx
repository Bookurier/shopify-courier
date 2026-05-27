import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, webhookId, payload } = await authenticate.webhook(request);
  const customerId = String(payload.customer?.id || "");

  await prisma.webhookReceipt.upsert({
    where: {
      shop_topic_webhookId: {
        shop,
        topic,
        webhookId,
      },
    },
    create: {
      shop,
      topic,
      webhookId,
      resourceId: customerId,
      payloadHash: String(JSON.stringify(payload).length),
      status: "processed",
    },
    update: {
      processedAt: new Date(),
      status: "processed",
    },
  });

  return new Response();
};

