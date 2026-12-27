import { CourierFailure } from "../failure";
import { parseAwbCode } from "../awb-code";
export function parseGlsCreation(data: Record<string, unknown>) {
  const { Labels, ...response } = data;
  const pdf =
    Array.isArray(Labels) &&
    Labels.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)
      ? Buffer.from(Labels)
      : Buffer.alloc(0);
  const stored = {
    ...response,
    label_pdf_base64:
      pdf.subarray(0, 5).toString() === "%PDF-" ? pdf.toString("base64") : "",
  };
  const rows = data.PrintLabelsInfoList;
  const knownValidationCodes = new Set([
    1, 7, 8, 11, 12, 13, 14, 23, 27, 28, 29, 30, 32, 33, 34, 43, 44, 48,
  ]);
  const errors = data.PrintLabelsErrorList;
  if (
    (rows === undefined ||
      rows === null ||
      (Array.isArray(rows) && rows.length === 0)) &&
    Array.isArray(errors) &&
    errors.length &&
    errors.every(
      (error) =>
        error &&
        (typeof error.ErrorCode === "number" ||
          (typeof error.ErrorCode === "string" &&
            /^[0-9]+$/.test(error.ErrorCode))) &&
        knownValidationCodes.has(Number(error.ErrorCode)),
    )
  ) {
    const failure = new CourierFailure(
      "GLS rejected shipment data. Check the address and shipment fields.",
      "invalid_data",
      stored,
    );
    throw failure;
  }
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  const awbCode = parseAwbCode(row?.ParcelNumber);
  if (
    !row ||
    !Number.isInteger(Number(row.ParcelId)) ||
    Number(row.ParcelId) <= 0 ||
    !/^[1-9][0-9]*$/.test(awbCode)
  ) {
    const error = new Error(
      "GLS parcel number is missing or ambiguous. Check MyGLS before retrying.",
    ) as Error & { payload: Record<string, unknown> };
    error.payload = stored;
    throw error;
  }
  return { awbCode, response: stored };
}
export function storedGlsPdf(responsePayload: string | null) {
  let response;
  try {
    response = JSON.parse(responsePayload || "{}");
  } catch {
    throw new Error("GLS stored label is invalid.");
  }
  const encoded =
    response?.create?.label_pdf_base64 ?? response?.label_pdf_base64;
  if (typeof encoded !== "string")
    throw new Error(
      "GLS label PDF is unavailable. Retrieve the existing label from MyGLS.",
    );
  const pdf = Buffer.from(encoded, "base64");
  if (pdf.subarray(0, 5).toString() !== "%PDF-")
    throw new Error(
      "GLS label PDF is unavailable. Retrieve the existing label from MyGLS.",
    );
  return pdf;
}
