"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/auth";
import { prisma } from "@/app/lib/prisma";

export type ActionResult = { error?: string };

/** Tope compatible con Decimal(10, 2) (máx. 99.999.999,99). */
const MAX_SHIPPING_COST = 99_999_999;
const MAX_ZONE_NAME_LENGTH = 80;
const MAX_SORT_ORDER = 9999;

/* El layout ya protege las pantallas, pero las Server Actions son endpoints
   propios: se pueden invocar sin pasar por la UI, así que revalidan sesión. */
async function requireAdmin() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    throw new Error("No autorizado");
  }
}

function readZoneName(formData: FormData): string | { error: string } {
  const raw = formData.get("name");
  const name = typeof raw === "string" ? raw.trim() : "";

  if (!name) return { error: "El nombre de la zona es obligatorio." };
  if (name.length > MAX_ZONE_NAME_LENGTH) {
    return {
      error: `El nombre no puede superar los ${MAX_ZONE_NAME_LENGTH} caracteres.`,
    };
  }

  return name;
}

function readSortOrder(formData: FormData): number | { error: string } {
  const raw = formData.get("sortOrder");
  const texto = typeof raw === "string" ? raw.trim() : "";

  if (texto === "") return 0;

  if (!/^\d+$/.test(texto)) {
    return { error: "El orden debe ser un número entero mayor o igual a 0." };
  }

  const parsed = Number(texto);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > MAX_SORT_ORDER) {
    return { error: `El orden debe estar entre 0 y ${MAX_SORT_ORDER}.` };
  }

  return parsed;
}

function revalidarEnvios() {
  revalidatePath("/admin/envios");
  revalidatePath("/admin");
  revalidatePath("/checkout");
}

export async function updateShippingCost(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();

  const raw = formData.get("shippingCost");
  const texto = typeof raw === "string" ? raw.trim() : "";

  if (!texto) {
    return { error: "Ingresá el costo de envío." };
  }

  if (!/^\d+$/.test(texto)) {
    return { error: "El costo de envío debe ser un número entero positivo." };
  }

  const parsed = Number(texto);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > MAX_SHIPPING_COST) {
    return {
      error: "El costo de envío debe ser un número entero mayor a 0.",
    };
  }

  try {
    await prisma.storeSettings.upsert({
      where: { id: 1 },
      update: { shippingCost: parsed.toFixed(2) },
      create: { id: 1, shippingCost: parsed.toFixed(2) },
    });
  } catch (e) {
    console.error("[admin envios] no se pudo actualizar el costo de envio", e);
    return { error: "No se pudo guardar el costo de envío. Intentá de nuevo." };
  }

  revalidarEnvios();
  return {};
}

export async function createShippingZone(
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();

  const name = readZoneName(formData);
  if (typeof name !== "string") return name;

  const sortOrder = readSortOrder(formData);
  if (typeof sortOrder !== "number") return sortOrder;

  const duplicate = await prisma.shippingZone.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
    select: { id: true, name: true },
  });

  if (duplicate) {
    return { error: `Ya existe una zona llamada "${duplicate.name}".` };
  }

  try {
    await prisma.shippingZone.create({
      data: { name, sortOrder, active: true },
    });
  } catch (e) {
    console.error("[admin envios] no se pudo crear la zona", e);
    return { error: "No se pudo crear la zona. Intentá de nuevo." };
  }

  revalidarEnvios();
  return {};
}

export async function updateShippingZone(
  id: string,
  formData: FormData,
): Promise<ActionResult> {
  await requireAdmin();

  if (typeof id !== "string" || id.trim() === "") {
    return { error: "Zona inválida." };
  }

  const name = readZoneName(formData);
  if (typeof name !== "string") return name;

  const sortOrder = readSortOrder(formData);
  if (typeof sortOrder !== "number") return sortOrder;

  const existing = await prisma.shippingZone.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!existing) {
    return { error: "La zona ya no existe." };
  }

  const duplicate = await prisma.shippingZone.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
    select: { id: true, name: true },
  });

  if (duplicate && duplicate.id !== id) {
    return { error: `Ya existe una zona llamada "${duplicate.name}".` };
  }

  try {
    await prisma.shippingZone.update({
      where: { id },
      data: { name, sortOrder },
    });
  } catch (e) {
    console.error("[admin envios] no se pudo actualizar la zona", e);
    return { error: "No se pudo actualizar la zona. Intentá de nuevo." };
  }

  revalidarEnvios();
  return {};
}

export async function toggleShippingZoneActive(
  id: string,
  active: boolean,
): Promise<ActionResult> {
  await requireAdmin();

  if (typeof id !== "string" || id.trim() === "" || typeof active !== "boolean") {
    return { error: "Datos inválidos." };
  }

  const existing = await prisma.shippingZone.findUnique({
    where: { id },
    select: { id: true },
  });

  if (!existing) {
    return { error: "La zona ya no existe." };
  }

  try {
    await prisma.shippingZone.update({
      where: { id },
      data: { active },
    });
  } catch (e) {
    console.error("[admin envios] no se pudo cambiar el estado de la zona", e);
    return { error: "No se pudo actualizar el estado de la zona." };
  }

  revalidarEnvios();
  return {};
}
