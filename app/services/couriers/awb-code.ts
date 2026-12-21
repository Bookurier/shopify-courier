// Keep long numeric identifiers as strings: converting them to Number loses digits.
export function parseAwbCode(value: unknown): string {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0 ? String(value) : "";
  }
  if (typeof value !== "string") return "";
  const code = value.trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(code)) return "";
  if (/^0+$/.test(code)) return "";
  return code;
}
