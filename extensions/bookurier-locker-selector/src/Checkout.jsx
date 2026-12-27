import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useMemo, useState } from "preact/hooks";
import {
  useApi,
  useShippingAddress,
  useDeliveryGroups,
  useApplyAttributeChange,
  useAppMetafields,
  useBuyerJourneyIntercept,
  useExtensionCapability,
} from "@shopify/ui-extensions/checkout/preact";

// The locker dropdown only shows when the selected shipping method title
// contains this token (case-insensitive), e.g. "SameDay Locker".
const SAMEDAY_METHOD_TOKEN = "sameday";

// Cart attribute keys written when the buyer picks a locker. The app reads
// these on the order to generate the SameDay AWB to the chosen locker.
const ATTR_ID = "sameday_locker_id";
const ATTR_NAME = "sameday_locker_name";
const ATTR_ADDRESS = "sameday_locker_address";

export default function extension() {
  render(<LockerSelector />, document.body);
}

function LockerSelector() {
  const { shop } = useApi();
  const address = useShippingAddress();
  const deliveryGroups = useDeliveryGroups();
  const applyAttributeChange = useApplyAttributeChange();
  const appMetafields = useAppMetafields();
  const canBlockProgress = useExtensionCapability("block_progress");

  const [lockers, setLockers] = useState([]);
  const [selected, setSelected] = useState("");
  // "idle" | "loading" | "ready" | "empty" | "error"
  const [status, setStatus] = useState("idle");

  const appUrl = readMetafield(appMetafields, "app_url");
  const secret = readMetafield(appMetafields, "pickup_points_secret");

  const countryCode = (address?.countryCode || "").toUpperCase();
  const city = address?.city || "";
  const provinceCode = address?.provinceCode || "";
  const shopDomain = shop?.myshopifyDomain || "";

  // True only when the buyer has selected a delivery method whose title
  // contains "sameday".
  const isSamedaySelected = useMemo(
    () => selectedMethodIsSameday(deliveryGroups),
    [deliveryGroups],
  );

  useBuyerJourneyIntercept(({ canBlockProgress }) => {
    if (
      canBlockProgress &&
      isSamedaySelected &&
      countryCode === "RO" &&
      !selected
    ) {
      return {
        behavior: "block",
        reason: "SameDay locker is required.",
        errors: [
          {
            message: "Selecteaza un locker SameDay pentru aceasta metoda de livrare.",
          },
        ],
      };
    }

    return { behavior: "allow" };
  });

  // Build the request URL only when everything we need is present.
  const requestUrl = useMemo(() => {
    if (!isSamedaySelected || countryCode !== "RO" || !appUrl || !shopDomain) {
      return null;
    }

    const base = appUrl.endsWith("/") ? appUrl.slice(0, -1) : appUrl;
    const params = new URLSearchParams({
      shop: shopDomain,
      countryCode,
      city,
      provinceCode,
    });
    if (secret) {
      params.set("secret", secret);
    }

    return `${base}/api/pickup-points?${params.toString()}`;
  }, [isSamedaySelected, countryCode, city, provinceCode, appUrl, secret, shopDomain]);

  useEffect(() => {
    setSelected("");

    if (!requestUrl) {
      setStatus("idle");
      setLockers([]);
      return;
    }

    const controller = new AbortController();
    setStatus("loading");

    fetch(requestUrl, {
      method: "GET",
      headers: { Accept: "application/json; charset=utf-8" },
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`Pickup points request failed: ${response.status}`);
        }
        return response.json();
      })
      .then((payload) => {
        const items = Array.isArray(payload?.lockers) ? payload.lockers : [];
        setLockers(items);
        setStatus(items.length > 0 ? "ready" : "empty");
      })
      .catch((error) => {
        if (error?.name === "AbortError") {
          return;
        }
        console.error("[bookurier-locker-selector]", error);
        setStatus("error");
        setLockers([]);
      });

    return () => controller.abort();
  }, [requestUrl]);

  async function handleChange(value) {
    setSelected(value);

    const locker = lockers.find((item) => String(item.lockerId) === value);

    await applyAttributeChange({
      type: "updateAttribute",
      key: ATTR_ID,
      value,
    });

    await applyAttributeChange({
      type: "updateAttribute",
      key: ATTR_NAME,
      value: locker?.name || "",
    });
    await applyAttributeChange({
      type: "updateAttribute",
      key: ATTR_ADDRESS,
      value: locker ? [locker.address1, locker.city].filter(Boolean).join(", ") : "",
    });
  }

  // Hidden unless a SameDay method is selected for a Romanian address and we
  // know which backend to call.
  if (!isSamedaySelected || countryCode !== "RO" || !appUrl) {
    return null;
  }

  if (status === "loading") {
    return (
      <s-stack direction="block" gap="small">
        <s-spinner accessibilityLabel="Se caută lockere SameDay" size="small" />
      </s-stack>
    );
  }

  if (status === "error") {
    return (
      <s-banner tone="critical" heading="Lockerele SameDay nu pot fi încărcate">
        <s-text>Te rugăm să reîncerci sau alege livrare la adresă.</s-text>
      </s-banner>
    );
  }

  if (status === "empty") {
    return (
      <s-banner tone="info" heading="Niciun locker SameDay disponibil">
        <s-text>Nu am găsit lockere pentru această adresă.</s-text>
      </s-banner>
    );
  }

  if (status !== "ready") {
    return null;
  }

  const options = [
    { value: "", label: "Alege un locker SameDay…" },
    ...lockers.map((locker) => ({
      value: String(locker.lockerId),
      label: lockerLabel(locker),
    })),
  ];

  return (
    <s-stack direction="block" gap="small">
      {!canBlockProgress && (
        <s-banner tone="warning" heading="Selectarea lockerului nu poate bloca checkout-ul">
          <s-text>Asigura-te ca ai ales un locker inainte sa finalizezi comanda.</s-text>
        </s-banner>
      )}
      <s-select
        label="Locker SameDay"
        value={selected}
        onChange={(event) => handleChange(
          /** @type {HTMLElementTagNameMap['s-select']} */ (event.currentTarget).value,
        )}
      >
        {options.map((option) => (
          <s-option key={option.value} value={option.value}>
            {option.label}
          </s-option>
        ))}
      </s-select>
    </s-stack>
  );
}

// Returns true when the selected delivery option of any group has a title
// containing the SameDay token.
function selectedMethodIsSameday(deliveryGroups) {
  for (const group of deliveryGroups || []) {
    const selectedHandle = group?.selectedDeliveryOption?.handle;
    if (!selectedHandle) {
      continue;
    }

    const option = (group.deliveryOptions || []).find(
      (item) => item.handle === selectedHandle,
    );
    const title = String(option?.title || "").toLowerCase();
    if (title.includes(SAMEDAY_METHOD_TOKEN)) {
      return true;
    }
  }

  return false;
}

function lockerLabel(locker) {
  const parts = [locker.name, locker.city].filter(Boolean);
  return parts.join(" — ") || String(locker.lockerId);
}

function readMetafield(appMetafields, key) {
  const entry = (appMetafields || []).find(
    (item) => item?.metafield?.key === key,
  );
  return String(entry?.metafield?.value || "").trim();
}
