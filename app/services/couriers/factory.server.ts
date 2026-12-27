import { DragonProvider } from "./dragon.server";
import { GlsProvider } from "./gls.server";
import { FanProvider } from "./fan.server";
import { DpdProvider } from "./dpd.server";
import { SamedayProvider } from "./sameday.server";
import type { ShopSettings } from "@prisma/client";
import {
  COURIER_BOOKURIER,
  COURIER_SAMEDAY_LOCKER,
} from "../../lib/bookurier.constants";
import { BookurierProvider } from "./bookurier.server";
import { SamedayLockerProvider } from "./sameday-locker.server";
import type { CourierProvider } from "./types";

type ProviderFactory = (settings: ShopSettings) => CourierProvider;
const providers = new Map<string, ProviderFactory>([
  ["dragon", (settings) => new DragonProvider(settings)],
  ["gls", (settings) => new GlsProvider(settings)],
  ["fan", (settings) => new FanProvider(settings)],
  ["dpd", (settings) => new DpdProvider(settings)],
  ["sameday", (settings) => new SamedayProvider(settings)],
  [COURIER_BOOKURIER, (settings) => new BookurierProvider(settings)],
  [COURIER_SAMEDAY_LOCKER, (settings) => new SamedayLockerProvider(settings)],
]);

export function supportsCourier(courier: string) {
  return providers.has(courier);
}

export function createCourierProvider(
  courier: string,
  settings: ShopSettings,
): CourierProvider {
  const create = providers.get(courier);
  if (!create) {
    throw new Error("Unsupported courier.");
  }
  // One provider/client per operation; credentials and tokens never cross shops.
  return create(settings);
}
