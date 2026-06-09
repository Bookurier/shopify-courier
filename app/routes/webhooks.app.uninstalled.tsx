import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);

  if (process.env.PRESERVE_SHOP_DATA_ON_UNINSTALL === "true") {
    await db.session.deleteMany({ where: { shop } });
    return new Response();
  }

  await db.$transaction([
    db.samedayLockerSelection.deleteMany({ where: { shop } }),
    db.courierAwb.deleteMany({ where: { shop } }),
    db.samedayPickupPoint.deleteMany({ where: { shop } }),
    db.samedayLocker.deleteMany({ where: { shop } }),
    db.webhookReceipt.deleteMany({ where: { shop } }),
    db.shopSettings.deleteMany({ where: { shop } }),
    db.session.deleteMany({ where: { shop } }),
  ]);

  return new Response();
};
