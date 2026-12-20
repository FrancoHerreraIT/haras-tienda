import { prisma } from "@/app/lib/prisma";
import { contar } from "@/app/lib/plural";
import { getStoreShippingCost } from "@/app/lib/shipping";
import ShippingSettingsForm from "@/components/admin/ShippingSettingsForm";
import ShippingZonesManager from "@/components/admin/ShippingZonesManager";
import { headingClass } from "@/components/admin/ui";

export const dynamic = "force-dynamic";

export default async function EnviosAdminPage() {
  const [shippingCost, savedSettings, zones] = await Promise.all([
    getStoreShippingCost(),
    prisma.storeSettings.findUnique({ where: { id: 1 }, select: { id: true } }),
    prisma.shippingZone.findMany({
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        active: true,
        sortOrder: true,
      },
    }),
  ]);

  const activeCount = zones.filter((zone) => zone.active).length;

  return (
    <div className="mx-auto max-w-6xl">
      <header className="border-b border-stone-200 pb-6">
        <span className="text-[10px] font-semibold tracking-wide text-[#8B5A2B]">
          Backoffice
        </span>
        <h1 className={`${headingClass} mt-2 text-2xl sm:text-3xl`}>Envíos</h1>
        <p className="mt-2 text-sm text-stone-500">
          Costo fijo y zonas de reparto. {contar(activeCount, "zona activa", "zonas activas")} de {zones.length}.
        </p>
      </header>

      <div className="mt-8 space-y-10">
        <ShippingSettingsForm
          initialCost={shippingCost}
          hasSavedSettings={savedSettings !== null}
        />

        <ShippingZonesManager rows={zones} />
      </div>
    </div>
  );
}
