import type { LoaderFunctionArgs } from "react-router";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  const shop = String(url.searchParams.get("shop") || "").trim();
  const secret = String(url.searchParams.get("secret") || "");
  const countryCode = String(url.searchParams.get("countryCode") || "").trim().toUpperCase();
  const city = normalize(url.searchParams.get("city"));
  const provinceCode = normalize(url.searchParams.get("provinceCode"));
  const latitude = numberOrNull(url.searchParams.get("latitude"));
  const longitude = numberOrNull(url.searchParams.get("longitude"));

  if (!shop || countryCode !== "RO") {
    return json({ lockers: [] });
  }

  // eslint-disable-next-line no-undef
  const expectedSecret = String(process.env.PICKUP_POINTS_SECRET || "");
  if (expectedSecret && secret !== expectedSecret) {
    return Response.json(
      { lockers: [], error: "Unauthorized pickup point request." },
      { status: 401 },
    );
  }

  const settings = await prisma.shopSettings.findUnique({
    where: { shop },
    select: { samedayEnabled: true, checkoutLockerStatus: true },
  });

  if (!settings?.samedayEnabled || settings.checkoutLockerStatus !== "eligible") {
    return json({ lockers: [] });
  }

  const rows = await prisma.samedayLocker.findMany({
    where: {
      shop,
      isActive: true,
    },
    select: {
      lockerId: true,
      name: true,
      city: true,
      county: true,
      address: true,
      postalCode: true,
      latitude: true,
      longitude: true,
      boxesCount: true,
    },
    take: 5000,
  });

  const lockers = rows
    .map((locker) => ({
      id: locker.lockerId,
      lockerId: locker.lockerId,
      name: locker.name,
      address1: locker.address || locker.name,
      city: locker.city || "",
      province: locker.county || "",
      provinceCode: normalizeProvinceCode(locker.county),
      zip: locker.postalCode || "",
      latitude: locker.latitude,
      longitude: locker.longitude,
      boxesCount: locker.boxesCount,
      score: scoreLocker(locker, { city, provinceCode, latitude, longitude }),
    }))
    .filter((locker) => locker.score > 0 && Number(locker.boxesCount || 0) > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, 20)
    .map((locker) => ({
      id: locker.id,
      lockerId: locker.lockerId,
      name: locker.name,
      address1: locker.address1,
      city: locker.city,
      province: locker.province,
      provinceCode: locker.provinceCode,
      zip: locker.zip,
      latitude: locker.latitude,
      longitude: locker.longitude,
      boxesCount: locker.boxesCount,
    }));

  return json({ lockers });
};

function scoreLocker(
  locker: {
    city: string | null;
    county: string | null;
    latitude: number | null;
    longitude: number | null;
  },
  target: {
    city: string;
    provinceCode: string;
    latitude: number | null;
    longitude: number | null;
  },
) {
  let score = 1;

  if (target.city && normalize(locker.city) === target.city) {
    score += 100;
  }

  if (target.provinceCode && normalizeProvinceCode(locker.county) === target.provinceCode) {
    score += 60;
  }

  if (
    target.latitude !== null &&
    target.longitude !== null &&
    locker.latitude !== null &&
    locker.longitude !== null
  ) {
    const distance = distanceKm(
      target.latitude,
      target.longitude,
      locker.latitude,
      locker.longitude,
    );
    score += Math.max(0, 80 - distance * 8);
  }

  return score;
}

function normalizeProvinceCode(value: unknown) {
  const normalized = normalize(value);
  const counties: Record<string, string> = {
    alba: "AB",
    arad: "AR",
    arges: "AG",
    bacau: "BC",
    bihor: "BH",
    bistrita: "BN",
    botosani: "BT",
    braila: "BR",
    brasov: "BV",
    bucuresti: "B",
    buzau: "BZ",
    calarasi: "CL",
    caras: "CS",
    cluj: "CJ",
    constanta: "CT",
    covasna: "CV",
    dambovita: "DB",
    dolj: "DJ",
    galati: "GL",
    giurgiu: "GR",
    gorj: "GJ",
    harghita: "HR",
    hunedoara: "HD",
    ialomita: "IL",
    iasi: "IS",
    ilfov: "IF",
    maramures: "MM",
    mehedinti: "MH",
    mures: "MS",
    neamt: "NT",
    olt: "OT",
    prahova: "PH",
    salaj: "SJ",
    satu: "SM",
    sibiu: "SB",
    suceava: "SV",
    teleorman: "TR",
    timis: "TM",
    tulcea: "TL",
    valcea: "VL",
    vaslui: "VS",
    vrancea: "VN",
  };

  return counties[normalized] || normalized.toUpperCase();
}

function distanceKm(
  latitudeA: number,
  longitudeA: number,
  latitudeB: number,
  longitudeB: number,
) {
  const earthRadiusKm = 6371;
  const dLat = degreesToRadians(latitudeB - latitudeA);
  const dLon = degreesToRadians(longitudeB - longitudeA);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(degreesToRadians(latitudeA)) *
      Math.cos(degreesToRadians(latitudeB)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function degreesToRadians(value: number) {
  return (value * Math.PI) / 180;
}

function numberOrNull(value: string | null) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalize(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function json(data: unknown) {
  return Response.json(data, {
    headers: {
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}