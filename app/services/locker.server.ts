import prisma from "../db.server";
import { SamedayClient, type SamedayLockerPayload } from "./sameday.server";

export type LockerListFilters = {
  city?: string | null;
  county?: string | null;
  q?: string | null;
  limit?: number;
};

export async function syncSamedayLockers(shop: string) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });

  if (!settings.samedayUsername || !settings.samedayPassword) {
    throw new Error("SameDay username or password is missing.");
  }

  const client = new SamedayClient(
    settings.samedayUsername,
    settings.samedayPassword,
    settings.samedayEnvironment,
  );

  await client.authenticate(true);

  const lockers: SamedayLockerPayload[] = [];
  const perPage = 500;
  const maxPages = 200;

  for (let page = 1; page <= maxPages; page += 1) {
    const batch = await client.getLockers(page, perPage);

    for (const locker of batch) {
      if (locker && typeof locker === "object") {
        lockers.push(locker);
      }
    }

    if (batch.length < perPage) {
      break;
    }
  }

  if (lockers.length === 0) {
    throw new Error("No lockers were returned by SameDay.");
  }

  const count = await upsertLockers(shop, lockers);

  await prisma.shopSettings.update({
    where: { shop },
    data: {
      lastLockerSyncAt: new Date(),
      lastLockerSyncCount: count,
      lastLockerSyncError: null,
    },
  });

  return { count };
}

export async function recordLockerSyncError(shop: string, error: unknown) {
  await prisma.shopSettings.update({
    where: { shop },
    data: {
      lastLockerSyncError:
        error instanceof Error ? error.message : "SameDay locker sync failed.",
    },
  });
}

export async function syncSamedayPickupPoints(shop: string) {
  const settings = await prisma.shopSettings.findUniqueOrThrow({
    where: { shop },
  });

  if (!settings.samedayUsername || !settings.samedayPassword) {
    throw new Error("SameDay username or password is missing.");
  }

  const client = new SamedayClient(
    settings.samedayUsername,
    settings.samedayPassword,
    settings.samedayEnvironment,
  );

  await client.authenticate(true);

  const pickupPoints: Record<string, unknown>[] = [];
  const perPage = 500;
  const maxPages = 200;

  for (let page = 1; page <= maxPages; page += 1) {
    const batch = await client.getPickupPoints(page, perPage);

    for (const pickupPoint of batch) {
      if (pickupPoint && typeof pickupPoint === "object") {
        pickupPoints.push(pickupPoint);
      }
    }

    if (batch.length < perPage) {
      break;
    }
  }

  if (pickupPoints.length === 0) {
    throw new Error("No pickup points were returned by SameDay.");
  }

  const activePickupPointIds = new Set<string>();

  await prisma.$transaction(async (tx) => {
    for (const pickupPoint of pickupPoints) {
      const pickupPointId = String(pickupPoint.id || pickupPoint.pickupPointId || "").trim();

      if (!pickupPointId) {
        continue;
      }

      activePickupPointIds.add(pickupPointId);

      await tx.samedayPickupPoint.upsert({
        where: {
          shop_pickupPointId: {
            shop,
            pickupPointId,
          },
        },
        create: normalizePickupPoint(shop, pickupPointId, pickupPoint),
        update: normalizePickupPoint(shop, pickupPointId, pickupPoint),
      });
    }

    if (activePickupPointIds.size === 0) {
      throw new Error("No valid pickup point IDs were returned by SameDay.");
    }

    await tx.samedayPickupPoint.updateMany({
      where: {
        shop,
        pickupPointId: { notIn: Array.from(activePickupPointIds) },
      },
      data: { isActive: false },
    });
  });

  const selectedPickupPoint =
    settings.samedayPickupPoint && activePickupPointIds.has(settings.samedayPickupPoint)
      ? settings.samedayPickupPoint
      : Array.from(activePickupPointIds)[0] || settings.samedayPickupPoint;

  await prisma.shopSettings.update({
    where: { shop },
    data: {
      samedayPickupPoint: selectedPickupPoint,
      lastPickupSyncAt: new Date(),
      lastPickupSyncCount: activePickupPointIds.size,
      lastPickupSyncError: null,
    },
  });

  return { count: activePickupPointIds.size, selectedPickupPoint };
}

export async function recordPickupSyncError(shop: string, error: unknown) {
  await prisma.shopSettings.update({
    where: { shop },
    data: {
      lastPickupSyncError:
        error instanceof Error ? error.message : "SameDay pickup point sync failed.",
    },
  });
}

export async function listActiveLockers(shop: string, filters: LockerListFilters = {}) {
  const limit = Math.min(Math.max(filters.limit || 100, 1), 500);
  const rows = await prisma.samedayLocker.findMany({
    where: {
      shop,
      isActive: true,
    },
    orderBy: [{ city: "asc" }, { name: "asc" }],
    take: 1000,
  });

  const city = normalize(filters.city);
  const county = normalize(filters.county);
  const q = normalize(filters.q);

  return rows
    .map((locker) => ({
      id: locker.lockerId,
      lockerId: locker.lockerId,
      name: locker.name,
      label: buildLockerLabel(locker),
      county: locker.county || "",
      city: locker.city || "",
      address: locker.address || "",
      postalCode: locker.postalCode || "",
      latitude: locker.latitude,
      longitude: locker.longitude,
      boxesCount: locker.boxesCount,
      syncVersion: locker.updatedAt.toISOString(),
      searchText: normalize(
        `${locker.name} ${locker.city || ""} ${locker.county || ""} ${
          locker.address || ""
        } ${locker.postalCode || ""}`,
      ),
    }))
    .filter((locker) => {
      if (city && normalize(locker.city) !== city) {
        return false;
      }

      if (county && normalize(locker.county) !== county) {
        return false;
      }

      if (q && !locker.searchText.includes(q)) {
        return false;
      }

      return true;
    })
    .slice(0, limit);
}

export async function findActiveLocker(shop: string, lockerId: string) {
  if (!lockerId.trim()) {
    return null;
  }

  return prisma.samedayLocker.findFirst({
    where: {
      shop,
      lockerId: lockerId.trim(),
      isActive: true,
    },
  });
}

async function upsertLockers(shop: string, lockers: SamedayLockerPayload[]) {
  const activeLockerIds = new Set<string>();

  await prisma.$transaction(async (tx) => {
    for (const locker of lockers) {
      const lockerId = String(locker.lockerId || "").trim();

      if (!lockerId) {
        continue;
      }

      activeLockerIds.add(lockerId);

      await tx.samedayLocker.upsert({
        where: {
          shop_lockerId: {
            shop,
            lockerId,
          },
        },
        create: normalizeLocker(shop, lockerId, locker),
        update: {
          ...normalizeLocker(shop, lockerId, locker),
          isActive: true,
        },
      });
    }

    if (activeLockerIds.size === 0) {
      throw new Error("No valid locker IDs were returned by SameDay.");
    }

    await tx.samedayLocker.updateMany({
      where: {
        shop,
        lockerId: { notIn: Array.from(activeLockerIds) },
      },
      data: { isActive: false },
    });
  });

  return activeLockerIds.size;
}

function normalizeLocker(
  shop: string,
  lockerId: string,
  locker: SamedayLockerPayload,
) {
  return {
    shop,
    lockerId,
    name: humanString(locker.name, `Locker #${lockerId}`),
    county: stringOrNull(locker.county),
    city: stringOrNull(locker.city),
    address: stringOrNull(locker.address),
    postalCode: stringOrNull(locker.postalCode),
    latitude: coordinate(locker.lat),
    longitude: coordinate(locker.long ?? locker.lng),
    boxesCount: resolveBoxCount(locker),
    countryCode: stringOrNull(locker.countryCode),
    rawPayload: JSON.stringify(locker),
    isActive: true,
  };
}

function normalizePickupPoint(
  shop: string,
  pickupPointId: string,
  pickupPoint: Record<string, unknown>,
) {
  return {
    shop,
    pickupPointId,
    name: humanString(pickupPoint.name || pickupPoint.alias, `Pickup point #${pickupPointId}`),
    county: stringOrNull(pickupPoint.county),
    city: stringOrNull(pickupPoint.city),
    address: stringOrNull(pickupPoint.address),
    rawPayload: JSON.stringify(pickupPoint),
    isActive: true,
  };
}

function buildLockerLabel(locker: {
  lockerId: string;
  name: string;
  city: string | null;
  county: string | null;
  postalCode: string | null;
  address: string | null;
}) {
  const details = [
    locker.city,
    locker.county,
    locker.postalCode,
    locker.address,
  ]
    .map((value) => value || "")
    .filter(Boolean)
    .join(", ");

  return details ? `${locker.name} (${details})` : locker.name || `Locker #${locker.lockerId}`;
}

function resolveBoxCount(locker: SamedayLockerPayload) {
  if (typeof locker.boxesCount === "number") {
    return locker.boxesCount;
  }

  if (Array.isArray(locker.availableBoxes)) {
    return locker.availableBoxes.length;
  }

  return 0;
}

function coordinate(value: unknown) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number * 10_000_000) / 10_000_000 : null;
}

function stringOrNull(value: unknown) {
  const string = humanString(value, "");
  return string || null;
}

function normalize(value: unknown) {
  return String(value || "").trim().toLowerCase();
}

function humanString(value: unknown, fallback: string) {
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim() || fallback;
  }

  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    for (const key of ["name", "alias", "label", "value", "ro", "en", "code"]) {
      const nested = record[key];
      if (typeof nested === "string" || typeof nested === "number") {
        const string = String(nested).trim();
        if (string) {
          return string;
        }
      }
    }
  }

  return fallback;
}
