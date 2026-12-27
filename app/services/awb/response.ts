export function extractTrackingStatus(
  response: Record<string, unknown> | null,
) {
  if (!response) {
    return "";
  }

  for (const key of ["status", "summary", "message", "name"]) {
    const value = response[key];
    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  const expedition = response.expeditionStatus;
  if (
    expedition &&
    typeof expedition === "object" &&
    !Array.isArray(expedition)
  ) {
    const fields = expedition as Record<string, unknown>;
    for (const key of ["statusLabel", "status"]) {
      const value = fields[key];
      if (typeof value === "string" && value.trim()) return value;
    }
  }

  if (Array.isArray(response.history) && response.history.length > 0) {
    return String(response.history[response.history.length - 1]?.status || "");
  }

  return "";
}

export function mergeResponsePayload(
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

export function serializeError(error: unknown) {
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

export function storedFulfillmentResult(responsePayload: string | null) {
  try {
    const result = JSON.parse(responsePayload || "{}").fulfillment;
    return {
      ok: result?.ok === true,
      reason:
        typeof result?.reason === "string"
          ? result.reason
          : "Tracking has not been synced.",
      fulfillmentId:
        typeof result?.fulfillmentId === "string" ? result.fulfillmentId : "",
    };
  } catch {
    return {
      ok: false,
      reason: "Stored tracking result is unavailable.",
      fulfillmentId: "",
    };
  }
}
