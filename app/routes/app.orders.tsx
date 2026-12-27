import { storedFulfillmentResult } from "../services/awb/response";
import { reconcileAwb } from "../services/awb/repository.server";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import { useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  generateAwbForRecord,
  refreshAwbForRecord,
  retryTrackingForRecord,
} from "../services/awb.server";
import { COURIER_SAMEDAY_LOCKER } from "../lib/bookurier.constants";
import {
  syncOrderFromShopify,
  syncRecentOrdersFromShopify,
} from "../services/shopify-admin.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const awbs = await prisma.courierAwb.findMany({
    where: { shop: session.shop },
    orderBy: { updatedAt: "desc" },
    take: 50,
    omit: { requestPayload: true },
    include: {
      attempts: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          courier: true,
          state: true,
          errorMessage: true,
          createdAt: true,
          awbCode: true,
        },
      },
    },
  });

  return {
    awbs: awbs.map(({ responsePayload, orderPayload, ...awb }) => ({
      ...awb,
      hasOrderPayload: Boolean(orderPayload),
      fulfillment: storedFulfillmentResult(responsePayload),
    })),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "");

  if (intent === "syncRecentOrders") {
    try {
      const results = await syncRecentOrdersFromShopify(
        admin,
        session.shop,
        25,
      );
      const recorded = results.filter((result) => result.recorded).length;
      const skipped = results.length - recorded;
      const skippedDetails = results
        .filter((result) => !result.recorded)
        .slice(0, 3)
        .map(
          (result) =>
            `${result.orderName || result.orderId}: ${result.reason || "unsupported"}`,
        )
        .join("; ");

      return {
        ok: true,
        message:
          skipped > 0
            ? `Synced ${recorded} supported Shopify orders. Skipped ${skipped}: ${skippedDetails}`
            : `Synced ${recorded} supported Shopify orders.`,
      };
    } catch (error) {
      return {
        ok: false,
        error: explainShopifyOrderAccessError(error),
      };
    }
  }

  if (intent === "syncOrder") {
    const orderId = String(formData.get("orderId") || "").trim();

    if (!orderId) {
      return { ok: false, error: "Shopify order id is required." };
    }

    try {
      const results = await syncOrderFromShopify(admin, session.shop, orderId);
      const result = results[0];

      return {
        ok: result?.recorded === true,
        message: result?.recorded
          ? `Synced ${result.orderName || result.orderId}.`
          : undefined,
        error: result?.recorded
          ? undefined
          : result?.reason || "Order is not supported by configured couriers.",
      };
    } catch (error) {
      return {
        ok: false,
        error: explainShopifyOrderAccessError(error),
      };
    }
  }

  if (
    ["cancelPreparation", "confirmExisting", "confirmAbsent"].includes(intent)
  ) {
    try {
      await reconcileAwb({
        shop: session.shop,
        id: String(formData.get("awbId") || ""),
        revision: Number(formData.get("revision")),
        action: intent as
          | "cancelPreparation"
          | "confirmExisting"
          | "confirmAbsent",
        awbCode: String(formData.get("confirmedAwb") || ""),
        confirmed: formData.get("verified") === "on",
        actor: session.onlineAccessInfo?.associated_user?.id
          ? String(session.onlineAccessInfo.associated_user.id)
          : session.id,
      });
      return {
        ok: true,
        message: "Verification saved. No new AWB was issued.",
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Verification failed.",
      };
    }
  }
  if (intent === "generateAwb") {
    const orderId = String(formData.get("orderId") || "");
    try {
      const result = await generateAwbForRecord({
        shop: session.shop,
        orderId,
        trigger: "manual",
        admin,
      });

      return {
        ok: true,
        message: `AWB generated: ${result.awbCode || result.status}`,
      };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error ? error.message : "AWB generation failed.",
      };
    }
  }

  if (intent === "retryTracking") {
    try {
      const awb = await retryTrackingForRecord(
        session.shop,
        String(formData.get("awbId") || ""),
        admin,
      );
      const result = storedFulfillmentResult(awb.responsePayload);
      return result.ok
        ? {
            ok: true,
            message: "Shopify tracking is synced. No new AWB was issued.",
          }
        : { ok: false, error: result.reason };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "Tracking sync failed.",
      };
    }
  }

  if (intent === "refreshAwb") {
    const awbId = String(formData.get("awbId") || "");
    try {
      const result = await refreshAwbForRecord(session.shop, awbId);

      return {
        ok: true,
        message: `Tracking refreshed: ${result.status || result.panelStatus}`,
      };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error ? error.message : "Tracking refresh failed.",
      };
    }
  }

  return { ok: false, error: "Unsupported action." };
};

export default function Orders() {
  const { awbs } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  return (
    <s-page heading="Orders / AWB">
      <s-section heading="Shopify orders">
        <div style={syncStyle}>
          <Form method="post">
            <input type="hidden" name="intent" value="syncRecentOrders" />
            <s-button type="submit">Sync recent orders</s-button>
          </Form>
          <Form method="post" style={syncOrderStyle}>
            <input type="hidden" name="intent" value="syncOrder" />
            <input
              name="orderId"
              placeholder="gid://shopify/Order/..."
              style={inputStyle}
            />
            <s-button type="submit">Sync order</s-button>
          </Form>
        </div>
      </s-section>

      <s-section heading="AWB queue">
        {actionData?.ok === true && (
          <s-paragraph>{actionData.message}</s-paragraph>
        )}
        {actionData?.ok === false && (
          <s-paragraph>{actionData.error}</s-paragraph>
        )}

        {awbs.length === 0 ? (
          <s-paragraph>
            No order records yet. Orders will appear after webhook validation or
            manual AWB actions.
          </s-paragraph>
        ) : (
          <div style={{ display: "grid", gap: 10 }}>
            {awbs.map((awb) => (
              <div key={awb.id} style={rowStyle}>
                <div>
                  <strong>{awb.orderName || awb.orderId}</strong>
                  <div>{awb.courier}</div>
                </div>
                <div>
                  <strong>{awb.panelStatus}</strong>
                  <div>{awb.awbCode || "No AWB yet"}</div>
                </div>
                <div>{awb.errorMessage || "Ready for next action."}</div>
                <div style={actionGridStyle}>
                  {awb.courier === COURIER_SAMEDAY_LOCKER ? (
                    awb.lockerId ? (
                      <div>Selected SameDay locker #{awb.lockerId}</div>
                    ) : (
                      <div style={actionGridStyle}>
                        <strong>Missing official pickup point selection</strong>
                        <span>
                          SameDay Locker AWB requires a Shopify pickup point
                          generated by this app.
                        </span>
                      </div>
                    )
                  ) : null}

                  {!awb.awbCode &&
                  awb.creationState === "idle" &&
                  awb.hasOrderPayload &&
                  (awb.courier !== COURIER_SAMEDAY_LOCKER || awb.lockerId) ? (
                    <Form method="post">
                      <input type="hidden" name="intent" value="generateAwb" />
                      <input type="hidden" name="orderId" value={awb.orderId} />
                      <s-button type="submit">Generate AWB</s-button>
                    </Form>
                  ) : awb.awbCode ? (
                    <div style={actionGridStyle}>
                      <Form method="post">
                        <input type="hidden" name="intent" value="refreshAwb" />
                        <input type="hidden" name="awbId" value={awb.id} />
                        <s-button type="submit">Refresh</s-button>
                      </Form>
                      <DownloadPdfButton awbId={awb.id} />
                      <div>
                        {awb.fulfillment.ok
                          ? "Shopify tracking synced."
                          : awb.fulfillment.reason}
                      </div>
                      <Form method="post">
                        <input
                          type="hidden"
                          name="intent"
                          value="retryTracking"
                        />
                        <input type="hidden" name="awbId" value={awb.id} />
                        <s-button type="submit">
                          Retry Shopify tracking
                        </s-button>
                      </Form>
                    </div>
                  ) : null}
                </div>
                {awb.attempts.length > 0 && (
                  <div style={{ gridColumn: "1 / -1" }}>
                    <strong>Courier attempts</strong>
                    <ol>
                      {awb.attempts.map((attempt) => (
                        <li key={attempt.id}>
                          {attempt.courier}: {attempt.state}
                          {attempt.awbCode ? ` — ${attempt.awbCode}` : ""}
                          {attempt.errorMessage
                            ? ` — ${attempt.errorMessage}`
                            : ""}
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
                {!awb.awbCode &&
                  ["uncertain", "preparing"].includes(awb.creationState) && (
                    <Form
                      method="post"
                      style={{ ...actionGridStyle, gridColumn: "1 / -1" }}
                    >
                      <input type="hidden" name="awbId" value={awb.id} />
                      <input
                        type="hidden"
                        name="revision"
                        value={awb.revision}
                      />
                      {awb.creationState === "preparing" ? (
                        <>
                          <label>
                            <input type="checkbox" name="verified" required />{" "}
                            Cancel preparation before shipment submission.
                          </label>
                          <button name="intent" value="cancelPreparation">
                            Cancel preparation
                          </button>
                        </>
                      ) : (
                        <>
                          <label>
                            <input type="checkbox" name="verified" required /> I
                            checked this order with the courier and verified the
                            result.
                          </label>
                          <input
                            name="confirmedAwb"
                            placeholder="Existing AWB number"
                            style={inputStyle}
                          />
                          <button name="intent" value="confirmExisting">
                            Confirm existing AWB
                          </button>
                          <button name="intent" value="confirmAbsent">
                            Confirm no AWB — allow manual retry
                          </button>
                        </>
                      )}
                    </Form>
                  )}
                {awb.creationState === "in_progress" && (
                  <p style={{ gridColumn: "1 / -1" }}>
                    Submission in progress. Do not retry. If the worker stopped
                    unexpectedly, operational verification is required before
                    recovery.
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </s-section>
    </s-page>
  );
}

function DownloadPdfButton({ awbId }: { awbId: string }) {
  const shopify = useAppBridge();
  const [isLoading, setIsLoading] = useState(false);

  async function downloadPdf() {
    setIsLoading(true);

    try {
      const token = await shopify.idToken();
      const response = await fetch(
        `/app/awb/${encodeURIComponent(awbId)}/label`,
        {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      );

      if (!response.ok) {
        throw new Error(`PDF download failed with HTTP ${response.status}.`);
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        getFilename(response.headers.get("content-disposition")) || "awb.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      shopify.toast.show(
        error instanceof Error ? error.message : "PDF download failed.",
        { isError: true },
      );
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <s-button type="button" onClick={downloadPdf} disabled={isLoading}>
      {isLoading ? "Downloading..." : "Download PDF"}
    </s-button>
  );
}

function getFilename(contentDisposition: string | null) {
  if (!contentDisposition) {
    return "";
  }

  const match = contentDisposition.match(/filename="([^"]+)"/i);
  return match?.[1] || "";
}

const rowStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 180px), 1fr))",
  gap: 12,
  alignItems: "center",
  border: "1px solid #dcdfe4",
  borderRadius: 8,
  padding: 12,
};

const actionGridStyle = {
  display: "grid",
  gap: 8,
};

const syncStyle = {
  display: "grid",
  gap: 12,
};

const syncOrderStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(260px, 1fr) auto",
  gap: 8,
};

const inputStyle = {
  minHeight: 36,
  border: "1px solid #c9cccf",
  borderRadius: 6,
  padding: "6px 10px",
};

function explainShopifyOrderAccessError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");

  if (message.toLowerCase().includes("access denied")) {
    return "Shopify denied order access. Reauthorize the app after confirming read_orders/write_orders scopes and Protected Customer Data.";
  }

  return message || "Shopify order sync failed.";
}
