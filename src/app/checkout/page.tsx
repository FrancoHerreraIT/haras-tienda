import {
  getActiveShippingZones,
  getStoreShippingCost,
} from "@/app/lib/shipping";
import CheckoutClient from "./CheckoutClient";

/* El costo de envío y las zonas activas se gestionan desde /admin/envios:
   esta página no puede quedar cacheada en build time. */
export const dynamic = "force-dynamic";

export default async function CheckoutPage() {
  const [shippingCost, shippingZones] = await Promise.all([
    getStoreShippingCost(),
    getActiveShippingZones(),
  ]);

  return (
    <CheckoutClient
      shippingCost={shippingCost}
      shippingZones={shippingZones.map((zone) => ({
        id: zone.id,
        name: zone.name,
      }))}
    />
  );
}
