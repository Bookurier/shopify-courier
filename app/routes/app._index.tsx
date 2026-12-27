import type { LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getOrCreateSettings } from "../services/settings.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const settings = await getOrCreateSettings(session.shop);
  const [activeLockers, awbCount, failedAwbs] = await Promise.all([
    prisma.samedayLocker.count({
      where: { shop: session.shop, isActive: true },
    }),
    prisma.courierAwb.count({
      where: { shop: session.shop },
    }),
    prisma.courierAwb.findMany({
      where: { shop: session.shop, panelStatus: "error" },
      orderBy: { updatedAt: "desc" },
      take: 5,
    }),
  ]);

  return {
    shop: session.shop,
    couriers: [
      {
        name: "Bookurier",
        enabled: settings.bookurierEnabled,
        configured: Boolean(
          settings.bookurierUsername &&
          settings.bookurierPassword &&
          settings.bookurierPickupPoint,
        ),
      },
      {
        name: "Sameday",
        enabled: settings.samedayAddressEnabled,
        configured: Boolean(
          settings.samedayUsername &&
          settings.samedayPassword &&
          settings.samedayPickupPoint,
        ),
      },
      {
        name: "Sameday Locker",
        enabled: settings.samedayEnabled,
        configured: Boolean(
          settings.samedayUsername &&
          settings.samedayPassword &&
          settings.samedayPickupPoint,
        ),
      },
      {
        name: "DPD",
        enabled: settings.dpdEnabled,
        configured: Boolean(settings.dpdUsername && settings.dpdPassword),
      },
      {
        name: "FAN Courier",
        enabled: settings.fanEnabled,
        configured: Boolean(
          settings.fanUsername &&
          settings.fanPassword &&
          settings.fanClientId &&
          Number(settings.fanLength) > 0 &&
          Number(settings.fanWidth) > 0 &&
          Number(settings.fanHeight) > 0,
        ),
      },
      {
        name: "GLS",
        enabled: settings.glsEnabled,
        configured: Boolean(
          settings.glsUsername &&
          settings.glsPassword &&
          settings.glsClientNumber &&
          settings.glsPickupName &&
          settings.glsPickupStreet &&
          settings.glsPickupCity &&
          settings.glsPickupPostcode &&
          settings.glsPickupPhone,
        ),
      },
      {
        name: "Dragon Star Curier",
        enabled: settings.dragonEnabled,
        configured: Boolean(settings.dragonApiKey),
      },
    ],
    checkoutLockerEligible: settings.checkoutLockerStatus === "eligible",
    activeLockers,
    awbCount,
    failedAwbs,
  };
};

export default function Dashboard() {
  const data = useLoaderData<typeof loader>();

  return (
    <s-page heading="Bookurier Courier">
      <s-section heading="Status">
        <div style={gridStyle}>
          {data.couriers.map((courier) => (
            <StatusCard key={courier.name} {...courier} />
          ))}
        </div>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px 24px",
            marginTop: 12,
            fontSize: 13,
            color: "#5c5f62",
          }}
        >
          <span>
            Locker selection:{" "}
            {data.checkoutLockerEligible ? "Checkout pickup" : "Unavailable"}
          </span>
          <span>
            Active lockers: <strong>{data.activeLockers}</strong>
          </span>
          <span>
            AWB records: <strong>{data.awbCount}</strong>
          </span>
        </div>
      </s-section>

      <s-section heading="Next actions">
        <s-stack direction="inline" gap="base">
          <s-link href="/app/settings">Configure credentials</s-link>
          <s-link href="/app/lockers">Sync lockers</s-link>
          <s-link href="/app/orders">Review orders</s-link>
        </s-stack>
      </s-section>

      <s-section heading="Recent AWB errors">
        {data.failedAwbs.length === 0 ? (
          <s-paragraph>No AWB errors recorded.</s-paragraph>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {data.failedAwbs.map((awb) => (
              <div key={awb.id} style={rowStyle}>
                <strong>{awb.orderName || awb.orderId}</strong>
                <span>{awb.courier}</span>
                <span>{awb.errorMessage || "Unknown error"}</span>
              </div>
            ))}
          </div>
        )}
      </s-section>
    </s-page>
  );
}

function StatusCard({
  name,
  enabled,
  configured,
}: {
  name: string;
  enabled: boolean;
  configured: boolean;
}) {
  const status = !enabled
    ? "Disabled"
    : configured
      ? "Configured"
      : "Missing setup";
  const color = !enabled ? "#616161" : configured ? "#047b5d" : "#8a5200";
  const background = !enabled ? "#f1f1f1" : configured ? "#e3f1df" : "#fff1d6";
  return (
    <div style={cardStyle}>
      <strong style={{ fontSize: 13 }}>{name}</strong>
      <span
        style={{
          fontSize: 12,
          borderRadius: 4,
          padding: "3px 6px",
          color,
          background,
          whiteSpace: "nowrap",
        }}
      >
        {status}
      </span>
    </div>
  );
}

const gridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 250px), 1fr))",
  gap: 8,
};

const cardStyle = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  border: "1px solid #dcdfe4",
  borderRadius: 6,
  padding: "10px 12px",
  background: "#fff",
};

const rowStyle = {
  display: "grid",
  gridTemplateColumns: "160px 140px 1fr",
  gap: 12,
  border: "1px solid #dcdfe4",
  borderRadius: 8,
  padding: 12,
};
