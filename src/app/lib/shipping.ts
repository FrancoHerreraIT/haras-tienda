/**
 * Helpers de envíos a domicilio que corren **solo** en el servidor.
 *
 * No se importa desde un Client Component: toca Prisma.
 *
 * El costo de envío y las zonas de reparto viven en la base (`StoreSettings`
 * y `ShippingZone`) y se gestionan desde `/admin/envios`.
 */
import { prisma } from "@/app/lib/prisma";

/** Valor por defecto si todavía no se guardó la fila única de StoreSettings. */
export const DEFAULT_SHIPPING_COST = 5000;

export interface ActiveShippingZone {
  id: string;
  name: string;
  sortOrder: number;
}

/**
 * Lee el costo fijo de envío desde `StoreSettings` (id: 1).
 *
 * Si la fila todavía no existe (o trae un valor inválido), hace fallback
 * seguro a `DEFAULT_SHIPPING_COST` y devuelve siempre un número.
 */
export async function getStoreShippingCost(): Promise<number> {
  const settings = await prisma.storeSettings.findUnique({
    where: { id: 1 },
    select: { shippingCost: true },
  });

  if (!settings) return DEFAULT_SHIPPING_COST;

  const cost = Number(settings.shippingCost);
  if (!Number.isFinite(cost) || cost < 0) return DEFAULT_SHIPPING_COST;

  return cost;
}

/**
 * Lista las zonas de reparto activas para el selector del checkout,
 * ordenadas por `sortOrder ASC, name ASC`.
 */
export async function getActiveShippingZones(): Promise<ActiveShippingZone[]> {
  return prisma.shippingZone.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      sortOrder: true,
    },
  });
}

/**
 * Verifica en la base que la zona exista y esté activa.
 *
 * Acepta tanto el `id` (UUID en texto) como el `name` (sin distinguir
 * mayúsculas/minúsculas). Devuelve la zona canónica o `null` si no existe o
 * está desactivada.
 */
export async function validateShippingZone(
  zoneIdOrName: string | null | undefined,
): Promise<ActiveShippingZone | null> {
  if (typeof zoneIdOrName !== "string") return null;

  const limpio = zoneIdOrName.trim();
  if (limpio === "") return null;

  return prisma.shippingZone.findFirst({
    where: {
      active: true,
      OR: [
        { id: limpio },
        { name: { equals: limpio, mode: "insensitive" } },
      ],
    },
    select: {
      id: true,
      name: true,
      sortOrder: true,
    },
  });
}
