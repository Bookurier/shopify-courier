import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, webhookId, payload } = await authenticate.webhook(request);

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
      resourceId: String(payload.customer?.id || ""),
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

