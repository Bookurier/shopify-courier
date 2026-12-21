export type CourierFailureKind = "refused" | "invalid_data";
export class CourierFailure extends Error {
  constructor(
    message: string,
    public readonly kind: CourierFailureKind,
    public readonly payload?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CourierFailure";
  }
}

// Only explicit adapter classifications prove that issuing another AWB is safe.
export function creationFailureKind(error: unknown) {
  return error instanceof CourierFailure ? error.kind : "uncertain";
}

export function redactCourierValue(
  value: unknown,
  settings: Record<string, unknown>,
): unknown {
  const secrets = Object.entries(settings)
    .filter(
      ([key, item]) =>
        /password|apikey|trackingkey/i.test(key) &&
        typeof item === "string" &&
        item.length > 0,
    )
    .map(([, item]) => item as string);
  function redact(item: unknown): unknown {
    if (typeof item === "string") {
      for (const secret of secrets)
        item = (item as string).split(secret).join("[redacted]");
      return (item as string).replace(
        /((?:authorization|password|token|api[_-]?key)\s*[:=]\s*)(?:Bearer\s+)?[^\s,;}]+/gi,
        "$1[redacted]",
      );
    }
    if (Array.isArray(item)) return item.map(redact);
    if (item && typeof item === "object")
      return Object.fromEntries(
        Object.entries(item).map(([key, val]) => [
          key,
          /password|authorization|token|api[_-]?key/i.test(key)
            ? "[redacted]"
            : key === "label_pdf_base64"
              ? val
              : redact(val),
        ]),
      );
    return item;
  }
  return redact(value);
}
export function courierErrorMessage(
  error: unknown,
  settings: Record<string, unknown>,
) {
  return String(
    redactCourierValue(
      error instanceof Error ? error.message : "Courier operation failed.",
      settings,
    ),
  ).slice(0, 1000);
}
