import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
  useSearchParams,
} from "react-router";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  listActiveLockers,
  recordLockerSyncError,
  syncSamedayLockers,
} from "../services/locker.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const q = url.searchParams.get("q") || "";
  const settings = await prisma.shopSettings.findUnique({
    where: { shop: session.shop },
  });
  const lockers = await listActiveLockers(session.shop, {
    q,
    limit: 100,
  });
  const activeCount = await prisma.samedayLocker.count({
    where: { shop: session.shop, isActive: true },
  });

  return {
    q,
    lockers,
    activeCount,
    lastLockerSyncAt: settings?.lastLockerSyncAt?.toISOString() || null,
    lastLockerSyncError: settings?.lastLockerSyncError || null,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);

  try {
    const result = await syncSamedayLockers(session.shop);
    return {
      ok: true,
      message: `Synced ${result.count} SameDay lockers.`,
    };
  } catch (error) {
    await recordLockerSyncError(session.shop, error);
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "SameDay locker sync failed.",
    };
  }
};

export default function Lockers() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [searchParams, setSearchParams] = useSearchParams();
  const isSyncing = navigation.state === "submitting";

  return (
    <s-page heading="SameDay lockers">
      <s-section heading="Sync">
        {actionData?.ok === true && <s-paragraph>{actionData.message}</s-paragraph>}
        {actionData?.ok === false && <s-paragraph>{actionData.error}</s-paragraph>}
        {data.lastLockerSyncError && (
          <s-paragraph>Last sync error: {data.lastLockerSyncError}</s-paragraph>
        )}
        <s-paragraph>
          Active lockers: {data.activeCount}
          {data.lastLockerSyncAt ? `, last sync ${data.lastLockerSyncAt}` : ""}
        </s-paragraph>
        <Form method="post">
          <s-button type="submit" {...(isSyncing ? { loading: true } : {})}>
            Sync SameDay lockers
          </s-button>
        </Form>
      </s-section>

      <s-section heading="Locker list">
        <input
          aria-label="Search lockers"
          defaultValue={data.q}
          placeholder="Search by name, city, county, address"
          onChange={(event) => {
            const next = new URLSearchParams(searchParams);
            const value = event.currentTarget.value.trim();
            if (value) {
              next.set("q", value);
            } else {
              next.delete("q");
            }
            setSearchParams(next, { replace: true });
          }}
          style={searchStyle}
        />
        <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
          {data.lockers.length === 0 ? (
            <s-paragraph>No lockers found.</s-paragraph>
          ) : (
            data.lockers.map((locker) => (
              <div key={locker.lockerId} style={rowStyle}>
                <strong>{locker.name}</strong>
                <span>{locker.city}</span>
                <span>{locker.county}</span>
                <span>{locker.address}</span>
              </div>
            ))
          )}
        </div>
      </s-section>
    </s-page>
  );
}

const searchStyle = {
  width: "100%",
  minHeight: 38,
  border: "1px solid #c9cccf",
  borderRadius: 6,
  padding: "7px 10px",
};

const rowStyle = {
  display: "grid",
  gridTemplateColumns: "minmax(180px, 1.2fr) minmax(120px, .8fr) minmax(120px, .8fr) 1.6fr",
  gap: 12,
  alignItems: "center",
  border: "1px solid #dcdfe4",
  borderRadius: 8,
  padding: 12,
};
