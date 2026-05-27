import type { LoaderFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { downloadLabelForRecord } from "../services/awb.server";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const label = await downloadLabelForRecord(session.shop, params.awbId || "");

  return new Response(label.body, {
    headers: {
      "Content-Type": label.contentType,
      "Content-Disposition": `inline; filename="${label.filename}"`,
    },
  });
};

