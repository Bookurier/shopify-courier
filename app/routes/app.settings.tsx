import { CourierRules } from "../components/CourierRules";
import { readRouting } from "../lib/courier-routing";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { useEffect, useRef, type CSSProperties } from "react";
import {
  Form,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { authenticate } from "../shopify.server";
import {
  getOrCreateSettings,
  saveSettings,
  saveCourierRouting,
  settingsFromForm,
} from "../services/settings.server";
import {
  recordLockerSyncError,
  recordPickupSyncError,
  syncSamedayLockers,
  syncSamedayPickupPoints,
} from "../services/locker.server";
import prisma from "../db.server";
import {
  BOOKURIER_SERVICES,
  CHECKOUT_LOCKER_ELIGIBLE,
  CHECKOUT_LOCKER_NOT_CONFIGURED,
  SAMEDAY_PACKAGE_TYPES,
} from "../lib/bookurier.constants";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const settings = await getOrCreateSettings(session.shop);
  const pickupPoints = await prisma.samedayPickupPoint.findMany({
    where: { shop: session.shop, isActive: true },
    orderBy: [{ city: "asc" }, { name: "asc" }],
    take: 500,
  });
  const activeLockerCount = await prisma.samedayLocker.count({
    where: { shop: session.shop, isActive: true },
  });

  const {
    bookurierPassword,
    samedayPassword,
    dpdPassword,
    fanPassword,
    dragonApiKey,
    glsPassword,
    ...publicSettings
  } = settings;
  return {
    settings: publicSettings,
    hasDragonApiKey: Boolean(dragonApiKey),
    hasGlsPassword: Boolean(glsPassword),
    hasFanPassword: Boolean(fanPassword),
    hasDpdPassword: Boolean(dpdPassword),
    hasBookurierPassword: Boolean(bookurierPassword),
    hasSamedayPassword: Boolean(samedayPassword),
    pickupPoints,
    activeLockerCount,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "save");

  if (intent === "saveRules") {
    try {
      await saveCourierRouting(
        session.shop,
        JSON.parse(String(formData.get("routing") || "null")),
      );
      return { ok: true, message: "Courier rules saved." };
    } catch (error) {
      return {
        ok: false,
        errors: [
          error instanceof Error
            ? error.message
            : "Unable to save courier rules.",
        ],
      };
    }
  }

  if (intent === "syncPickupPoints") {
    try {
      const result = await syncSamedayPickupPoints(session.shop);
      return {
        ok: true,
        message: `Synced ${result.count} SameDay pickup points.`,
      };
    } catch (error) {
      await recordPickupSyncError(session.shop, error);
      return {
        ok: false,
        errors: [
          error instanceof Error
            ? error.message
            : "SameDay pickup point sync failed.",
        ],
      };
    }
  }

  if (intent === "syncLockers") {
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
        errors: [
          error instanceof Error
            ? error.message
            : "SameDay locker sync failed.",
        ],
      };
    }
  }

  const result = await saveSettings(session.shop, settingsFromForm(formData));

  if (!result.ok) {
    return { ok: false, errors: result.errors };
  }

  return { ok: true, message: "Settings saved." };
};

export default function Settings() {
  const {
    settings,
    hasDragonApiKey,
    hasGlsPassword,
    hasFanPassword,
    hasDpdPassword,
    hasBookurierPassword,
    hasSamedayPassword,
    pickupPoints,
    activeLockerCount,
  } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSaving = navigation.state === "submitting";
  const errors = actionData?.ok === false ? actionData.errors || [] : [];
  const feedbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (actionData) {
      feedbackRef.current?.scrollIntoView({ block: "center" });
      feedbackRef.current?.focus({ preventScroll: true });
    }
  }, [actionData]);

  return (
    <s-page heading="Courier settings">
      <Form method="post">
        <div style={pageContentStyle}>
          <s-section heading="Bookurier">
            <div style={sectionContentStyle}>
              <label style={checkboxStyle}>
                <input
                  name="bookurierEnabled"
                  type="checkbox"
                  defaultChecked={settings.bookurierEnabled}
                />
                Enable Bookurier
              </label>
              <div style={formGridStyle}>
                <Field
                  label="API username"
                  name="bookurierUsername"
                  defaultValue={settings.bookurierUsername || ""}
                />
                <Field
                  label="API password"
                  name="bookurierPassword"
                  type="password"
                  placeholder={
                    hasBookurierPassword
                      ? "Leave blank to keep current password"
                      : ""
                  }
                />
                <Field
                  label="Tracking API key"
                  name="bookurierApiKey"
                  defaultValue={settings.bookurierApiKey || ""}
                />
                <Field
                  label="Default pickup point"
                  name="bookurierPickupPoint"
                  defaultValue={settings.bookurierPickupPoint || ""}
                />
                <label style={fieldStyle}>
                  <span>Default service</span>
                  <select
                    name="bookurierDefaultService"
                    defaultValue={settings.bookurierDefaultService}
                    style={inputStyle}
                  >
                    {BOOKURIER_SERVICES.map((service) => (
                      <option key={service.id} value={service.id}>
                        {service.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </s-section>

          <s-section heading="SameDay">
            <div style={sectionContentStyle}>
              <input type="hidden" name="samedayAddressPresent" value="1" />
              <label style={checkboxStyle}>
                <input
                  name="samedayAddressEnabled"
                  type="checkbox"
                  defaultChecked={settings.samedayAddressEnabled}
                />
                Enable Sameday address delivery
              </label>
              <label style={checkboxStyle}>
                <input
                  name="samedayEnabled"
                  type="checkbox"
                  defaultChecked={settings.samedayEnabled}
                />
                Enable SameDay Locker
              </label>
              <div style={formGridStyle}>
                <label style={fieldStyle}>
                  <span>Environment</span>
                  <select
                    name="samedayEnvironment"
                    defaultValue={settings.samedayEnvironment}
                    style={inputStyle}
                  >
                    <option value="prod">Production</option>
                    <option value="demo">Demo</option>
                  </select>
                </label>
                <Field
                  label="API username"
                  name="samedayUsername"
                  defaultValue={settings.samedayUsername || ""}
                />
                <Field
                  label="API password"
                  name="samedayPassword"
                  type="password"
                  placeholder={
                    hasSamedayPassword
                      ? "Leave blank to keep current password"
                      : ""
                  }
                />
                <label style={fieldStyle}>
                  <span>Pickup point</span>
                  {pickupPoints.length > 0 ? (
                    <select
                      name="samedayPickupPoint"
                      defaultValue={settings.samedayPickupPoint || ""}
                      style={inputStyle}
                    >
                      <option value="">Select pickup point</option>
                      {pickupPoints.map((pickupPoint) => (
                        <option
                          key={pickupPoint.id}
                          value={pickupPoint.pickupPointId}
                        >
                          {formatPickupPointOption(pickupPoint)}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      name="samedayPickupPoint"
                      defaultValue={settings.samedayPickupPoint || ""}
                      style={inputStyle}
                    />
                  )}
                </label>
                <label style={fieldStyle}>
                  <span>Package type</span>
                  <select
                    name="samedayPackageType"
                    defaultValue={settings.samedayPackageType}
                    style={inputStyle}
                  >
                    {SAMEDAY_PACKAGE_TYPES.map((type) => (
                      <option key={type.id} value={type.id}>
                        {type.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          </s-section>

          <s-section heading="DPD">
            <div style={sectionContentStyle}>
              <input type="hidden" name="dpdPresent" value="1" />
              <label style={checkboxStyle}>
                <input
                  type="checkbox"
                  name="dpdEnabled"
                  defaultChecked={settings.dpdEnabled}
                />
                Enable DPD
              </label>
              <div style={formGridStyle}>
                <Field
                  label="API username"
                  name="dpdUsername"
                  defaultValue={settings.dpdUsername || ""}
                />
                <Field
                  label="API password"
                  name="dpdPassword"
                  type="password"
                  placeholder={
                    hasDpdPassword ? "Leave blank to keep current password" : ""
                  }
                />
              </div>
            </div>
          </s-section>

          <s-section heading="FAN Courier">
            <div style={sectionContentStyle}>
              <input type="hidden" name="fanPresent" value="1" />
              <label style={checkboxStyle}>
                <input
                  type="checkbox"
                  name="fanEnabled"
                  defaultChecked={settings.fanEnabled}
                />
                Enable FAN Courier
              </label>
              <div style={formGridStyle}>
                <Field
                  label="API username"
                  name="fanUsername"
                  defaultValue={settings.fanUsername || ""}
                />
                <Field
                  label="API password"
                  name="fanPassword"
                  type="password"
                  placeholder={
                    hasFanPassword ? "Leave blank to keep current password" : ""
                  }
                />
                <Field
                  label="Client ID"
                  name="fanClientId"
                  defaultValue={settings.fanClientId}
                />
                <Field
                  label="Parcel length (cm)"
                  name="fanLength"
                  defaultValue={settings.fanLength}
                />
                <Field
                  label="Parcel width (cm)"
                  name="fanWidth"
                  defaultValue={settings.fanWidth}
                />
                <Field
                  label="Parcel height (cm)"
                  name="fanHeight"
                  defaultValue={settings.fanHeight}
                />
              </div>
            </div>
          </s-section>
          <s-section heading="GLS">
            <div style={sectionContentStyle}>
              <input type="hidden" name="glsPresent" value="1" />
              <label style={checkboxStyle}>
                <input
                  type="checkbox"
                  name="glsEnabled"
                  defaultChecked={settings.glsEnabled}
                />
                Enable GLS
              </label>
              <div style={formGridStyle}>
                <label style={fieldStyle}>
                  Environment
                  <select
                    name="glsEnvironment"
                    defaultValue={settings.glsEnvironment}
                    style={inputStyle}
                  >
                    <option value="prod">Production</option>
                    <option value="demo">Demo</option>
                  </select>
                </label>
                <Field
                  label="API username"
                  name="glsUsername"
                  defaultValue={settings.glsUsername || ""}
                />
                <Field
                  label="API password"
                  name="glsPassword"
                  type="password"
                  placeholder={
                    hasGlsPassword ? "Leave blank to keep current password" : ""
                  }
                />
                <Field
                  label="Client number"
                  name="glsClientNumber"
                  defaultValue={settings.glsClientNumber}
                />
                <Field
                  label="Pickup name"
                  name="glsPickupName"
                  defaultValue={settings.glsPickupName}
                />
                <Field
                  label="Pickup street"
                  name="glsPickupStreet"
                  defaultValue={settings.glsPickupStreet}
                />
                <Field
                  label="Pickup locality"
                  name="glsPickupCity"
                  defaultValue={settings.glsPickupCity}
                />
                <Field
                  label="Pickup postcode"
                  name="glsPickupPostcode"
                  defaultValue={settings.glsPickupPostcode}
                />
                <Field
                  label="Pickup phone"
                  name="glsPickupPhone"
                  defaultValue={settings.glsPickupPhone}
                />
              </div>
            </div>
          </s-section>
          <s-section heading="Dragon Star Curier">
            <div style={sectionContentStyle}>
              <input type="hidden" name="dragonPresent" value="1" />
              <label style={checkboxStyle}>
                <input
                  type="checkbox"
                  name="dragonEnabled"
                  defaultChecked={settings.dragonEnabled}
                />
                Enable Dragon Star Curier
              </label>
              <div style={formGridStyle}>
                <Field
                  label="API key"
                  name="dragonApiKey"
                  type="password"
                  placeholder={
                    hasDragonApiKey ? "Leave blank to keep current key" : ""
                  }
                />
                <Field
                  label="Sender branch ID (optional)"
                  name="dragonBranchId"
                  defaultValue={settings.dragonBranchId}
                />
                <label style={fieldStyle}>
                  <span>Cash on delivery payment type</span>
                  <select
                    name="dragonCodPaymentType"
                    defaultValue={settings.dragonCodPaymentType}
                    style={inputStyle}
                  >
                    <option value="cash">Cash</option>
                    <option value="bankOrder">Bank order</option>
                    <option value="cheque">Cheque</option>
                    <option value="account">Account</option>
                  </select>
                </label>
              </div>
              <p style={{ ...mutedTextStyle, margin: 0, fontSize: 13, lineHeight: 1.5 }}>
                Create the API key in myDSC: Settings → API access, after
                enabling two-factor authentication. Authorize your server
                public IP.
              </p>
            </div>
          </s-section>
          <s-section heading="SameDay data sync">
            <div style={statusGridStyle}>
              <StatusBox
                title="Pickup points"
                primary={`${pickupPoints.length} active`}
                secondary={
                  settings.lastPickupSyncAt
                    ? `Last sync ${settings.lastPickupSyncAt.toISOString()}`
                    : "Not synced yet"
                }
                error={settings.lastPickupSyncError}
              />
              <StatusBox
                title="Customer lockers"
                primary={`${activeLockerCount} active`}
                secondary={
                  settings.lastLockerSyncAt
                    ? `Last sync ${settings.lastLockerSyncAt.toISOString()}`
                    : "Not synced yet"
                }
                error={settings.lastLockerSyncError}
              />
            </div>
          </s-section>

          <s-section heading="Checkout locker selector">
            <div style={formGridStyle}>
              <label style={fieldStyle}>
                <span>Checkout locker selector</span>
                <select
                  name="checkoutLockerStatus"
                  defaultValue={settings.checkoutLockerStatus}
                  style={inputStyle}
                >
                  <option value={CHECKOUT_LOCKER_NOT_CONFIGURED}>
                    Unavailable on this store
                  </option>
                  <option value={CHECKOUT_LOCKER_ELIGIBLE}>
                    Eligible checkout / Shopify Plus
                  </option>
                </select>
              </label>
              <StatusBox
                title="SameDay Locker checkout"
                primary={
                  settings.checkoutLockerStatus === CHECKOUT_LOCKER_ELIGIBLE
                    ? "Available through the checkout UI extension."
                    : "Unavailable for this store."
                }
              />
            </div>
          </s-section>

          <s-section heading="Automation and mapping">
            <div style={sectionContentStyle}>
              <label style={checkboxStyle}>
                <input
                  name="autoAwbEnabled"
                  type="checkbox"
                  defaultChecked={settings.autoAwbEnabled}
                />
                Enable auto AWB when eligible
              </label>
              <div style={formGridStyle}>
                <Field
                  label="Auto AWB trigger status names"
                  name="autoAwbStatusNames"
                  defaultValue={settings.autoAwbStatusNames}
                />
                <Field
                  label="Address delivery shipping method names"
                  name="bookurierShippingNames"
                  defaultValue={settings.bookurierShippingNames}
                />
                <Field
                  label="SameDay Locker shipping method names"
                  name="samedayShippingNames"
                  defaultValue={settings.samedayShippingNames}
                />
              </div>
            </div>
          </s-section>

          {actionData && (
            <div
              ref={feedbackRef}
              tabIndex={-1}
              role={actionData.ok ? "status" : "alert"}
            >
              {errors.length > 0 && (
                <s-section heading="Fix these settings">
                  <s-unordered-list>
                    {errors.map((error) => (
                      <s-list-item key={error}>{error}</s-list-item>
                    ))}
                  </s-unordered-list>
                </s-section>
              )}

              {actionData?.ok === true && (
                <s-section heading="Saved">
                  <s-paragraph>{actionData.message}</s-paragraph>
                </s-section>
              )}
            </div>
          )}

          <div style={buttonRowStyle}>
            <button
              type="submit"
              name="intent"
              value="save"
              style={buttonStyle}
            >
              {isSaving ? "Saving..." : "Save settings"}
            </button>
            <button
              type="submit"
              name="intent"
              value="syncPickupPoints"
              style={secondaryButtonStyle}
            >
              Sync SameDay pickup points
            </button>
            <button
              type="submit"
              name="intent"
              value="syncLockers"
              style={secondaryButtonStyle}
            >
              Sync SameDay lockers
            </button>
          </div>
        </div>
      </Form>
      <CourierRules initial={readRouting(settings)} />
    </s-page>
  );
}

function Field({
  label,
  name,
  defaultValue,
  type = "text",
  placeholder = "",
  wide = false,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  type?: string;
  placeholder?: string;
  wide?: boolean;
}) {
  return (
    <label style={wide ? wideFieldStyle : fieldStyle}>
      <span>{label}</span>
      <input
        name={name}
        type={type}
        defaultValue={defaultValue}
        placeholder={placeholder}
        style={inputStyle}
      />
    </label>
  );
}

function StatusBox({
  title,
  primary,
  secondary,
  error,
}: {
  title: string;
  primary: string;
  secondary?: string;
  error?: string | null;
}) {
  return (
    <div style={syncStatusStyle}>
      <strong>{title}</strong>
      <span>{primary}</span>
      {secondary && <span style={mutedTextStyle}>{secondary}</span>}
      {error && <span style={errorTextStyle}>{error}</span>}
    </div>
  );
}

function formatPickupPointOption(pickupPoint: {
  pickupPointId: string;
  name: string;
  city: string | null;
  rawPayload?: string | null;
}) {
  const raw = parsePickupPointPayload(pickupPoint.rawPayload);
  const name = cleanDisplayValue(pickupPoint.name, raw.alias || raw.name);
  const city = cleanDisplayValue(pickupPoint.city, raw.city);
  const details = [name, city].filter(Boolean).join(" - ");
  return details || `Pickup point #${pickupPoint.pickupPointId}`;
}

function parsePickupPointPayload(rawPayload?: string | null) {
  try {
    const payload = JSON.parse(rawPayload || "{}") as Record<string, unknown>;
    return {
      name: humanDisplayValue(payload.name),
      alias: humanDisplayValue(payload.alias),
      city: humanDisplayValue(payload.city),
    };
  } catch {
    return { name: "", alias: "", city: "" };
  }
}

function cleanDisplayValue(value: unknown, fallback = "") {
  const text = humanDisplayValue(value);
  return text && text !== "[object Object]" ? text : fallback;
}

function humanDisplayValue(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim();
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["name", "alias", "label", "value", "ro", "en", "code"]) {
      const nested = humanDisplayValue(record[key]);
      if (nested) {
        return nested;
      }
    }
  }

  return "";
}

const pageContentStyle: CSSProperties = {
  maxWidth: 1120,
  margin: "0 auto",
  display: "grid",
  gap: 16,
};

const sectionContentStyle: CSSProperties = {
  display: "grid",
  gap: 16,
};

const formGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 300px), 1fr))",
  gap: 16,
  alignItems: "end",
};

const fieldStyle: CSSProperties = {
  display: "grid",
  gap: 8,
  minWidth: 0,
  color: "#202223",
  fontSize: 14,
  fontWeight: 500,
};

const wideFieldStyle: CSSProperties = {
  ...fieldStyle,
  gridColumn: "1 / -1",
};

const checkboxStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  minHeight: 36,
  color: "#202223",
  fontSize: 14,
  fontWeight: 500,
};

const inputStyle: CSSProperties = {
  boxSizing: "border-box",
  width: "100%",
  minWidth: 0,
  minHeight: 40,
  border: "1px solid #c9cccf",
  borderRadius: 6,
  padding: "8px 12px",
  background: "#fff",
  color: "#202223",
  fontSize: 14,
};

const buttonRowStyle: CSSProperties = {
  display: "flex",
  flexWrap: "wrap",
  gap: 10,
  paddingTop: 4,
};

const statusGridStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
  gap: 12,
};

const syncStatusStyle: CSSProperties = {
  display: "grid",
  gap: 6,
  minWidth: 0,
  border: "1px solid #dcdfe4",
  borderRadius: 8,
  padding: 14,
  background: "#fff",
  color: "#202223",
  fontSize: 14,
};

const mutedTextStyle: CSSProperties = {
  color: "#6d7175",
};

const errorTextStyle: CSSProperties = {
  color: "#b42318",
};

const buttonStyle = {
  minHeight: 38,
  border: "1px solid #202223",
  borderRadius: 6,
  padding: "7px 14px",
  background: "#202223",
  color: "#fff",
  cursor: "pointer",
};

const secondaryButtonStyle = {
  ...buttonStyle,
  border: "1px solid #c9cccf",
  background: "#fff",
  color: "#202223",
};
