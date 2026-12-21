import {
  writeFulfillmentTracking,
  type AdminGraphql,
} from "../shopify-admin.server";

export async function writeTrackingIfPossible(input: {
  admin?: AdminGraphql;
  orderId: string;
  awbCode: string;
  company: string;
}) {
  if (!input.admin) {
    return { ok: false, reason: "Shopify Admin client not provided." };
  }

  try {
    return await writeFulfillmentTracking({
      admin: input.admin,
      orderId: input.orderId,
      company: input.company,
      number: input.awbCode,
    });
  } catch (error) {
    return {
      ok: false,
      reason:
        error instanceof Error
          ? error.message
          : "Shopify fulfillment write-back failed.",
    };
  }
}
