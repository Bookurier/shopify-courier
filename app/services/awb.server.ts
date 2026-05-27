import prisma from "../db.server";
import {
  COURIER_BOOKURIER,
  COURIER_SAMEDAY_LOCKER,
  PANEL_STATUS_ERROR,
  PANEL_STATUS_GENERATED,
  PANEL_STATUS_PENDING,
} from "../lib/bookurier.constants";
import {
  BookurierClient,
  extractBookurierAwbCode,
} from "./bookurier.server";
import { findActiveLocker } from "./locker.server";
import {
  buildBookurierPayload,
  buildSamedayPayload,
  type ShopifyOrderPayload,
} from "./payload-builders.server";
import {
  extractSamedayAwbCode,
  SamedayClient,
} from "./sameday.server";
import {
  writeFulfillmentTracking,
  type AdminGraphql,
} from "./shopify-admin.server";

export async function generateAwbForRecord(input: {
  shop: string;
  orderId: string;
  trigger: "manual" | "auto";
  allowExisting?: boolean;
  admin?: AdminGraphql;
}) {
  const awb = await prisma.courierAwb.findUniqueOrThrow({
    where: {
      shop_orderId: {
        shop: input.shop,
        orderId: input.orderId,
      },
    },
  });

  if (awb.awbCode && !input.allowExisting) {
    throw new Error("AWB already exists for this order.");
  }

  const orderPayload = awb.orderPayload || awb.requestPayload;

  if (!orderPayload) {
    throw new Error("Order payload is missing. Re-sync the order before AWB generation.");
  }

  const order = JSON.parse(orderPayload) as ShopifyOrderPayload;

  if (awb.courier === COURIER_BOOKURIER) {
    return generateBookurierAwb(input.shop, input.orderId, order, input.trigger, input.admin);
  }

  if (awb.courier === COURIER_SAMEDAY_LOCKER) {
    return generateSamedayAwb(
      input.shop,
      input.orderId,
      order,
      awb.lockerId,
      input.trigger,
      input.admin,
    );
  }

  throw new Error("Order shipping method is not supported by Bookurier Courier.");
}

export async function refreshAwbForRecord(shop: string, awbId: string) {
  const awb = await prisma.courierAwb.findFirstOrThrow({
    where: { id: awbId, shop },
  });

  if (!awb.awbCode) {
    throw new Error("No AWB exists for this order.");
  }

  const settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop } });
  let trackingResponse: Record<string, unknown>;

  if (awb.courier === COURIER_BOOKURIER) {
    const client = new BookurierClient(
      settings.bookurierUsername || "",
      settings.bookurierPassword || "",
      settings.bookurierApiKey || "",
    );
    trackingResponse = await client.getAwbHistory(awb.awbCode);
  } else if (awb.courier === COURIER_SAMEDAY_LOCKER) {
    const client = new SamedayClient(
      settings.samedayUsername || "",
      settings.samedayPassword || "",
      settings.samedayEnvironment,
    );
    trackingResponse = await client.getAwbStatus(awb.awbCode);
  } else {
    throw new Error("Unsupported courier.");
  }

  return prisma.courierAwb.update({
    where: { id: awb.id },
    data: {
      status: extractTrackingStatus(trackingResponse) || awb.status,
      panelStatus: PANEL_STATUS_GENERATED,
      panelStatusCheckedAt: new Date(),
      errorMessage: null,
      responsePayload: mergeResponsePayload(awb.responsePayload, "tracking", trackingResponse),
    },
  });
}

export async function downloadLabelForRecord(shop: string, awbId: string) {
  const awb = await prisma.courierAwb.findFirstOrThrow({
    where: { id: awbId, shop },
  });

  if (!awb.awbCode) {
    throw new Error("No AWB exists for this order.");
  }

  const settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop } });

  if (awb.courier === COURIER_BOOKURIER) {
    const client = new BookurierClient(
      settings.bookurierUsername || "",
      settings.bookurierPassword || "",
      settings.bookurierApiKey || "",
    );
    const content = await client.printAwbs([awb.awbCode], "pdf", "m", 0);

    return {
      filename: `bookurier-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: Buffer.from(content, "binary"),
    };
  }

  if (awb.courier === COURIER_SAMEDAY_LOCKER) {
    const client = new SamedayClient(
      settings.samedayUsername || "",
      settings.samedayPassword || "",
      settings.samedayEnvironment,
    );
    const content = await client.downloadAwbPdf(awb.awbCode, "A6");

    return {
      filename: `sameday-awb-${awb.awbCode}.pdf`,
      contentType: "application/pdf",
      body: Buffer.from(content),
    };
  }

  throw new Error("Unsupported courier.");
}

async function generateBookurierAwb(
  shop: string,
  orderId: string,
  order: ShopifyOrderPayload,
  trigger: string,
  admin?: AdminGraphql,
) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop } });
  const requestPayload = buildBookurierPayload(order, settings);

  await markPending(shop, orderId, COURIER_BOOKURIER, requestPayload, trigger);

  try {
    const client = new BookurierClient(
      settings.bookurierUsername || "",
      settings.bookurierPassword || "",
      settings.bookurierApiKey || "",
    );
    const createResponse = await client.createAwb(requestPayload);
    const awbCode = extractBookurierAwbCode(createResponse);

    if (!awbCode) {
      throw new Error("Bookurier did not return an AWB code.");
    }

    let trackingResponse: Record<string, unknown> | null = null;
    let providerStatus = "AWB created";

    if (client.hasTrackingConfiguration()) {
      try {
        trackingResponse = await client.getAwbHistory(awbCode);
        providerStatus = extractTrackingStatus(trackingResponse) || providerStatus;
      } catch {
        trackingResponse = null;
      }
    }

    const fulfillment = await writeTrackingIfPossible({
      admin,
      orderId,
      awbCode,
      company: "Bookurier",
    });

    return prisma.courierAwb.update({
      where: { shop_orderId: { shop, orderId } },
      data: {
        awbCode,
        panelStatus: PANEL_STATUS_GENERATED,
        panelStatusCheckedAt: new Date(),
        errorMessage: null,
        responsePayload: JSON.stringify({
          create: createResponse,
          tracking: trackingResponse,
          fulfillment,
        }),
        labelUrl: null,
        // Store the provider status in the existing status slot for now.
        status: providerStatus,
      },
    });
  } catch (error) {
    await markError(shop, orderId, COURIER_BOOKURIER, error);
    throw error;
  }
}

async function generateSamedayAwb(
  shop: string,
  orderId: string,
  order: ShopifyOrderPayload,
  lockerId: string | null,
  trigger: string,
  admin?: AdminGraphql,
) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop } });

  if (!settings.samedayEnabled) {
    throw new Error("SameDay Locker is disabled.");
  }

  if (!lockerId) {
    throw new Error("No SameDay locker selected for this order.");
  }

  const locker = await findActiveLocker(shop, lockerId);
  if (!locker) {
    throw new Error("Selected SameDay locker is no longer active.");
  }

  if (locker.boxesCount <= 0) {
    throw new Error("Selected SameDay locker has no available boxes. Re-sync the order or choose another pickup point.");
  }

  const client = new SamedayClient(
    settings.samedayUsername || "",
    settings.samedayPassword || "",
    settings.samedayEnvironment,
  );
  const serviceCandidates = await resolveSamedayServiceCandidates(shop, client, locker.boxesCount);
  let lastError: unknown = null;

  for (const serviceId of serviceCandidates) {
    const requestPayload = buildSamedayPayload(order, settings, locker, serviceId);
    await markPending(shop, orderId, COURIER_SAMEDAY_LOCKER, requestPayload, trigger);

    try {
      const createResponse = await client.createAwb(requestPayload);
      const awbCode = extractSamedayAwbCode(createResponse);

      if (!awbCode) {
        throw new Error("SameDay did not return an AWB code.");
      }

      let trackingResponse: Record<string, unknown> | null = null;
      let providerStatus = "AWB created";

      try {
        trackingResponse = await client.getAwbStatus(awbCode);
        providerStatus = extractTrackingStatus(trackingResponse) || providerStatus;
      } catch {
        trackingResponse = null;
      }

      const fulfillment = await writeTrackingIfPossible({
        admin,
        orderId,
        awbCode,
        company: "SameDay",
      });

      return prisma.courierAwb.update({
        where: { shop_orderId: { shop, orderId } },
        data: {
          awbCode,
          lockerId,
          status: providerStatus,
          panelStatus: PANEL_STATUS_GENERATED,
          panelStatusCheckedAt: new Date(),
          errorMessage: null,
          responsePayload: JSON.stringify({
            create: createResponse,
            tracking: trackingResponse,
            fulfillment,
          }),
        },
      });
    } catch (error) {
      lastError = error;
      if (!isValidationFailure(error)) {
        break;
      }
    }
  }

  await markError(shop, orderId, COURIER_SAMEDAY_LOCKER, lastError);
  throw lastError instanceof Error ? lastError : new Error("SameDay AWB could not be generated.");
}

async function writeTrackingIfPossible(input: {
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
      reason: error instanceof Error ? error.message : "Shopify fulfillment write-back failed.",
    };
  }
}

async function resolveSamedayServiceCandidates(
  shop: string,
  client: SamedayClient,
  boxesCount: number,
) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({ where: { shop } });
  let serviceMap = parseServiceMap(settings.samedayServicesCache);

  if (!serviceMap.LN || !serviceMap.LH) {
    try {
      const services = await client.getServices(1, 500);
      for (const service of services) {
        const id = Number(service.id || 0);
        const code = String(service.serviceCode || service.code || "").toUpperCase();
        if (id > 0 && (code === "LN" || code === "LH")) {
          serviceMap[code] = id;
        }
      }

      await prisma.shopSettings.update({
        where: { shop },
        data: { samedayServicesCache: JSON.stringify(serviceMap) },
      });
    } catch {
      serviceMap = { LN: serviceMap.LN || 15, LH: serviceMap.LH || 17 };
    }
  }

  const lockerService = serviceMap.LN || 15;
  const homeService = serviceMap.LH || 17;
  const candidates = boxesCount > 0 ? [lockerService, homeService] : [homeService];

  return Array.from(new Set(candidates.filter((id) => id > 0)));
}

async function markPending(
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

async function markError(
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
      errorMessage: error instanceof Error ? error.message : "AWB generation failed.",
      responsePayload: JSON.stringify({
        error: serializeError(error),
      }),
    },
  });
}

function parseServiceMap(value: string | null) {
  const fallback = { LN: 15, LH: 17 };

  try {
    const parsed = JSON.parse(value || "{}") as Record<string, unknown>;
    return {
      LN: Number(parsed.LN || fallback.LN),
      LH: Number(parsed.LH || fallback.LH),
    };
  } catch {
    return fallback;
  }
}

function extractTrackingStatus(response: Record<string, unknown> | null) {
  if (!response) {
    return "";
  }

  for (const key of ["status", "summary", "message", "name"]) {
    const value = response[key];
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  if (Array.isArray(response.history) && response.history.length > 0) {
    return String(response.history[response.history.length - 1]?.status || "");
  }

  return "";
}

function mergeResponsePayload(
  current: string | null,
  key: string,
  value: Record<string, unknown>,
) {
  let payload: Record<string, unknown> = {};

  try {
    payload = JSON.parse(current || "{}") as Record<string, unknown>;
  } catch {
    payload = {};
  }

  payload[key] = value;

  return JSON.stringify(payload);
}

function isValidationFailure(error: unknown) {
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  return (
    message.includes("validation failed") ||
    message.includes("http 400") ||
    message.includes("http 500")
  );
}

function serializeError(error: unknown) {
  if (!(error instanceof Error)) {
    return { message: "AWB generation failed.", payload: error };
  }

  const apiError = error as Error & { status?: number; payload?: unknown };
  return {
    name: error.name,
    message: error.message,
    status: apiError.status,
    payload: apiError.payload,
  };
}
