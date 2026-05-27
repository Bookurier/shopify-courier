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
    settings: {
      bookurierConfigured:
        Boolean(settings.bookurierUsername) &&
        Boolean(settings.bookurierPassword) &&
        Boolean(settings.bookurierPickupPoint),
      samedayConfigured:
        settings.samedayEnabled &&
        Boolean(settings.samedayUsername) &&
        Boolean(settings.samedayPassword),
      checkoutLockerEligible: settings.checkoutLockerStatus === "eligible",
      lastLockerSyncAt: settings.lastLockerSyncAt?.toISOString() || null,
      lastLockerSyncError: settings.lastLockerSyncError,
    },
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
          <StatusCard
            title="Bookurier"
            value={data.settings.bookurierConfigured ? "Configured" : "Missing setup"}
          />
          <StatusCard
            title="SameDay"
            value={data.settings.samedayConfigured ? "Configured" : "Disabled or incomplete"}
          />
          <StatusCard
            title="Locker selection"
            value={data.settings.checkoutLockerEligible ? "Checkout pickup" : "Unavailable"}
          />
          <StatusCard title="Active lockers" value={String(data.activeLockers)} />
          <StatusCard title="AWB records" value={String(data.awbCount)} />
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

function StatusCard({ title, value }: { title: string; value: string }) {
  return (
    <div style={cardStyle}>
      <div style={{ color: "#5c5f62", fontSize: 13 }}>{title}</div>
      <div style={{ fontSize: 20, fontWeight: 650 }}>{value}</div>
    </div>
  );
}

const gridStyle = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: 12,
};

const cardStyle = {
  border: "1px solid #dcdfe4",
  borderRadius: 8,
  padding: 16,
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
