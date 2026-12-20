/**
 * Reglas de checkout que corren **solo** en el servidor.
 *
 * No se importa desde un Client Component: toca Prisma.
 *
 * Viven aca y no dentro de un endpoint porque hay dos caminos de compra
 * (Mercado Pago y transferencia) y los dos tienen que cobrar igual: del body
 * se leen `productId` y `quantity`, el precio se relee con Prisma y el costo
 * de envío sale siempre de `StoreSettings`.
 */
import { prisma } from "@/app/lib/prisma";
import {
  DELIVERY_PICKUP,
  DELIVERY_SHIPPING,
  MAX_ITEMS_CHECKOUT,
  MAX_SHIPPING_ADDRESS,
  MAX_SHIPPING_FLOOR_APT,
  MAX_SHIPPING_NOTES,
  MAX_SHIPPING_TIME_WINDOW,
  OUT_OF_ZONE_VALUE,
  errorDocumentoFacturacion,
  esCondicionIva,
  esDni,
  esEmail,
  esTelefono,
  esTipoEntrega,
  normalizarDocumento,
  type CheckoutLine,
  type DeliveryType,
} from "@/app/lib/checkout";
import { CLIENTE_SIN_IDENTIFICAR } from "@/app/lib/orders";
import {
  buscarSucursalHabilitada,
  nombreSucursal,
  type PickupBranch,
} from "@/app/lib/branches";
import {
  getStoreShippingCost,
  validateShippingZone,
} from "@/app/lib/shipping";
import { formatearPesos } from "@/app/lib/orderEmail";
import { superaLimite } from "@/app/lib/rateLimit";
import { contarUnidades } from "@/app/lib/plural";

/** Linea pedida por el cliente, con la forma ya verificada en runtime. */
export type LineaPedida = CheckoutLine;

/** Linea resuelta contra la base: esto es lo que se cobra. */
export interface LineaResuelta {
  productId: string;
  title: string;
  /** Categoria, para que MP muestre algo mas que el titulo. */
  description: string | null;
  pictureUrl: string | null;
  quantity: number;
  /** Precio unitario en centavos. */
  unitPriceCents: number;
}

/**
 * Valida la forma del body. Llega de la red, asi que en runtime puede ser
 * cualquier cosa por mas que el tipo diga otra cosa.
 *
 * Devuelve las lineas agrupadas por producto, o un mensaje de error.
 */
export function parsearLineas(payload: unknown): LineaPedida[] | string {
  if (typeof payload !== "object" || payload === null) {
    return "El body tiene que ser un objeto JSON.";
  }

  const { items } = payload as { items?: unknown };

  if (!Array.isArray(items) || items.length === 0) {
    return "Mandá al menos un item en `items`.";
  }

  if (items.length > MAX_ITEMS_CHECKOUT) {
    return `No se aceptan mas de ${MAX_ITEMS_CHECKOUT} items por compra.`;
  }

  const porProducto = new Map<string, number>();

  for (const crudo of items as Array<Record<string, unknown>>) {
    const { productId, quantity } = crudo ?? {};

    if (typeof productId !== "string" || productId.trim() === "") {
      return "Cada item necesita un `productId`.";
    }

    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      return `El item ${productId} tiene una \`quantity\` invalida.`;
    }

    const id = productId.trim();
    porProducto.set(id, (porProducto.get(id) ?? 0) + quantity);
  }

  return [...porProducto].map(([productId, quantity]) => ({
    productId,
    quantity,
  }));
}

/** Recorta un texto que vino de la red; null si no trajo nada util. */
const texto = (valor: unknown) =>
  typeof valor === "string" && valor.trim() !== "" ? valor.trim() : null;

/** Tope de largo para los textos libres: nombres y razones sociales. */
const MAX_TEXTO = 120;

/** Tope para el domicilio de facturación: calle, número, piso, localidad y provincia. */
const MAX_DOMICILIO = 200;

function errorDatosCliente(datos: {
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  documento: string | null;
  condicion: unknown;
  domicilio: string | null;
  deliveryType: DeliveryType | null;
  retiroNombre: string | null;
  retiroApellido: string | null;
  retiroDni: string | null;
  shippingZoneRaw: string | null;
  shippingAddress: string | null;
  shippingFloorApt: string | null;
  shippingNotes: string | null;
  shippingTimeWindow: string | null;
}): string | null {
  if (!datos.nombre) return "Ingresá el nombre y apellido o la razón social.";
  if (!datos.email) return "Ingresá tu email.";
  if (!esEmail(datos.email)) {
    return "Revisá el email: no parece una dirección válida.";
  }
  if (!datos.telefono) return "Ingresá un teléfono de contacto.";
  if (!esTelefono(datos.telefono)) {
    return "Revisá el teléfono: solo números, con o sin código de área.";
  }

  if (!esCondicionIva(datos.condicion)) {
    return "Elegí tu condición frente al IVA.";
  }

  const errorDocumento = errorDocumentoFacturacion(
    datos.documento ?? "",
    datos.condicion,
  );
  if (errorDocumento) return errorDocumento;

  if (!datos.domicilio) return "Ingresá el domicilio de facturación.";
  if (datos.domicilio.length > MAX_DOMICILIO) {
    return `El domicilio no puede superar los ${MAX_DOMICILIO} caracteres.`;
  }

  if (datos.nombre.length > MAX_TEXTO) {
    return `Los nombres no pueden superar los ${MAX_TEXTO} caracteres.`;
  }

  if (!datos.deliveryType) {
    return "Elegí si retirás en sucursal o si te enviamos el pedido a domicilio.";
  }

  if (datos.deliveryType === DELIVERY_PICKUP) {
    if (!datos.retiroNombre || !datos.retiroApellido) {
      return "Indicá el nombre y apellido de quién retira el pedido.";
    }

    if (!esDni(normalizarDocumento(datos.retiroDni ?? "") ?? "")) {
      return "Revisá el DNI de quién retira: tiene 7 u 8 números.";
    }

    if (
      datos.retiroNombre.length > MAX_TEXTO ||
      datos.retiroApellido.length > MAX_TEXTO
    ) {
      return `Los nombres no pueden superar los ${MAX_TEXTO} caracteres.`;
    }
  } else {
    if (!datos.shippingZoneRaw) {
      return "Elegí la zona de envío.";
    }

    if (datos.shippingZoneRaw === OUT_OF_ZONE_VALUE) {
      return "Por el momento no llegamos a esa zona. Elegí retiro por Homa Mall o escribinos por WhatsApp.";
    }

    if (!datos.shippingAddress) {
      return "Ingresá la dirección de entrega (calle y altura).";
    }

    if (datos.shippingAddress.length > MAX_SHIPPING_ADDRESS) {
      return `La dirección de envío no puede superar los ${MAX_SHIPPING_ADDRESS} caracteres.`;
    }

    if (
      datos.shippingFloorApt &&
      datos.shippingFloorApt.length > MAX_SHIPPING_FLOOR_APT
    ) {
      return `Piso / Depto no puede superar los ${MAX_SHIPPING_FLOOR_APT} caracteres.`;
    }

    if (datos.shippingNotes && datos.shippingNotes.length > MAX_SHIPPING_NOTES) {
      return `Las referencias no pueden superar los ${MAX_SHIPPING_NOTES} caracteres.`;
    }

    if (
      datos.shippingTimeWindow &&
      datos.shippingTimeWindow.length > MAX_SHIPPING_TIME_WINDOW
    ) {
      return `La franja horaria no puede superar los ${MAX_SHIPPING_TIME_WINDOW} caracteres.`;
    }
  }

  return null;
}

/**
 * Toma los datos del comprador del body, valida facturación y los campos
 * síncronos de retiro/envío, y prepara la carga para Order y MP payer.
 *
 * La verificación en base de `shippingZone` y la lectura de `shippingCost`
 * se hacen aparte en `resolverEntrega()` porque son asíncronas.
 */
export function parsearCliente(payload: unknown) {
  const { customer } = (payload ?? {}) as { customer?: Record<string, unknown> };

  const nombreCompleto = texto(customer?.name);
  const email = texto(customer?.email);
  const telefono = texto(customer?.phone);
  const documento = texto(customer?.taxId);
  const condicion = customer?.taxCondition;
  const domicilio = texto(customer?.billingAddress);

  const rawDelivery = customer?.deliveryType;
  const deliveryType: DeliveryType | null = esTipoEntrega(rawDelivery)
    ? rawDelivery
    : null;

  const esRetiro = deliveryType === DELIVERY_PICKUP;
  const esEnvio = deliveryType === DELIVERY_SHIPPING;

  const retiroNombre = esRetiro ? texto(customer?.pickupFirstName) : null;
  const retiroApellido = esRetiro ? texto(customer?.pickupLastName) : null;
  const retiroDni = esRetiro ? texto(customer?.pickupDni) : null;
  const sucursal = esRetiro
    ? buscarSucursalHabilitada(texto(customer?.pickupBranch))
    : null;

  const shippingZoneRaw = esEnvio ? texto(customer?.shippingZone) : null;
  const shippingAddress = esEnvio ? texto(customer?.shippingAddress) : null;
  const shippingFloorApt = esEnvio ? texto(customer?.shippingFloorApt) : null;
  const shippingNotes = esEnvio ? texto(customer?.shippingNotes) : null;
  const shippingTimeWindow = esEnvio ? texto(customer?.shippingTimeWindow) : null;

  const error = errorDatosCliente({
    nombre: nombreCompleto,
    email,
    telefono,
    documento,
    condicion,
    domicilio,
    deliveryType,
    retiroNombre,
    retiroApellido,
    retiroDni,
    shippingZoneRaw,
    shippingAddress,
    shippingFloorApt,
    shippingNotes,
    shippingTimeWindow,
  });

  const taxId = documento ? normalizarDocumento(documento) : null;
  const pickupDni = retiroDni ? normalizarDocumento(retiroDni) : null;

  const [primerNombre, ...resto] = (nombreCompleto ?? "").split(/\s+/);
  const apellido = resto.join(" ");

  return {
    error,
    deliveryType,
    shippingZoneRaw,
    shippingAddress,
    shippingFloorApt,
    shippingNotes,
    shippingTimeWindow,
    orden: {
      customerName: nombreCompleto ?? CLIENTE_SIN_IDENTIFICAR.customerName,
      customerEmail: email ?? CLIENTE_SIN_IDENTIFICAR.customerEmail,
      customerPhone: telefono ?? CLIENTE_SIN_IDENTIFICAR.customerPhone,
      customerTaxId: taxId,
      customerTaxCondition: esCondicionIva(condicion) ? condicion : null,
      customerBillingAddress: domicilio,
      pickupFirstName: retiroNombre,
      pickupLastName: retiroApellido,
      pickupDni,
      pickupBranch: sucursal?.id ?? null,
    },
    payer: {
      ...(primerNombre ? { name: primerNombre } : {}),
      ...(apellido ? { surname: apellido } : {}),
      ...(email ? { email } : {}),
      ...(telefono ? { phone: { number: telefono } } : {}),
      ...(taxId
        ? {
            identification: {
              type: taxId.length === 11 ? "CUIT" : "DNI",
              number: taxId,
            },
          }
        : {}),
    },
    sucursal: sucursal as PickupBranch | null,
  };
}

export type EntregaResuelta =
  | {
      ok: true;
      deliveryType: DeliveryType;
      pickupBranch: string | null;
      shippingCostCents: number;
      shippingZoneName: string | null;
      shippingData: {
        deliveryType: DeliveryType;
        shippingZone: string | null;
        shippingAddress: string | null;
        shippingFloorApt: string | null;
        shippingNotes: string | null;
        shippingTimeWindow: string | null;
        shippingCost: string;
        shippingStatus: string | null;
      };
      notaLog: string;
    }
  | { ok: false; error: string };

/**
 * Resuelve y valida en base la modalidad de entrega elegida por el cliente.
 *
 * - Para retiro: exige una sucursal con `retiroHabilitado === true`.
 * - Para envío: exige que la zona exista y esté activa en `ShippingZone` y
 *   toma el costo directamente de `StoreSettings` (nunca del cliente).
 */
export async function resolverEntrega(
  cliente: ReturnType<typeof parsearCliente>,
): Promise<EntregaResuelta> {
  if (cliente.deliveryType === DELIVERY_PICKUP) {
    if (!cliente.sucursal) {
      return {
        ok: false,
        error: "Elegí una sucursal habilitada para retirar tu pedido.",
      };
    }

    return {
      ok: true,
      deliveryType: DELIVERY_PICKUP,
      pickupBranch: cliente.sucursal.id,
      shippingCostCents: 0,
      shippingZoneName: null,
      shippingData: {
        deliveryType: DELIVERY_PICKUP,
        shippingZone: null,
        shippingAddress: null,
        shippingFloorApt: null,
        shippingNotes: null,
        shippingTimeWindow: null,
        shippingCost: "0.00",
        shippingStatus: null,
      },
      notaLog: `Retira en: ${nombreSucursal(cliente.sucursal.id)}.`,
    };
  }

  if (cliente.deliveryType === DELIVERY_SHIPPING) {
    if (
      !cliente.shippingZoneRaw ||
      cliente.shippingZoneRaw === OUT_OF_ZONE_VALUE
    ) {
      return {
        ok: false,
        error:
          "Por el momento no llegamos a esa zona. Elegí retiro por Homa Mall o escribinos por WhatsApp.",
      };
    }

    const [zona, shippingCost] = await Promise.all([
      validateShippingZone(cliente.shippingZoneRaw),
      getStoreShippingCost(),
    ]);

    if (!zona) {
      return {
        ok: false,
        error:
          "La zona de envío elegida no está disponible. Elegí una zona habilitada o retiro por Homa Mall.",
      };
    }

    const shippingCostCents = Math.round(shippingCost * 100);
    const direccionCompleta = [
      cliente.shippingAddress,
      cliente.shippingFloorApt ? `(${cliente.shippingFloorApt})` : null,
    ]
      .filter(Boolean)
      .join(" ");

    return {
      ok: true,
      deliveryType: DELIVERY_SHIPPING,
      pickupBranch: null,
      shippingCostCents,
      shippingZoneName: zona.name,
      shippingData: {
        deliveryType: DELIVERY_SHIPPING,
        shippingZone: zona.name,
        shippingAddress: cliente.shippingAddress,
        shippingFloorApt: cliente.shippingFloorApt,
        shippingNotes: cliente.shippingNotes,
        shippingTimeWindow: cliente.shippingTimeWindow,
        shippingCost: (shippingCostCents / 100).toFixed(2),
        shippingStatus: "pending",
      },
      notaLog:
        `Envío a domicilio — Zona: ${zona.name}. ` +
        `Dirección: ${direccionCompleta}. ` +
        `Costo de envío: ${formatearPesos(shippingCostCents / 100)}.`,
    };
  }

  return {
    ok: false,
    error: "Elegí si retirás en sucursal o si te enviamos el pedido a domicilio.",
  };
}

/**
 * Cruza lo pedido con la base y arma las lineas a cobrar.
 */
export async function resolverLineas(
  pedidas: LineaPedida[],
): Promise<LineaResuelta[] | string> {
  const productos = await prisma.product.findMany({
    where: {
      id: { in: pedidas.map((linea) => linea.productId) },
      isActive: true,
    },
    select: {
      id: true,
      title: true,
      price: true,
      stock: true,
      images: true,
      category: { select: { name: true } },
    },
  });

  const porId = new Map(productos.map((producto) => [producto.id, producto]));
  const resueltas: LineaResuelta[] = [];

  for (const linea of pedidas) {
    const producto = porId.get(linea.productId);

    if (!producto) {
      return "Uno de los productos del carrito ya no está disponible. Actualizá la página e intentá de nuevo.";
    }

    if (producto.stock < linea.quantity) {
      return producto.stock === 0
        ? `Nos quedamos sin stock de "${producto.title}".`
        : `${producto.stock === 1 ? "Solo queda" : "Solo quedan"} ${contarUnidades(producto.stock)} de "${producto.title}".`;
    }

    const unitPriceCents = Math.round(Number(producto.price) * 100);

    if (!Number.isFinite(unitPriceCents) || unitPriceCents <= 0) {
      console.error("[checkout] producto con precio invalido", {
        productId: producto.id,
        price: producto.price,
      });
      return `No pudimos calcular el precio de "${producto.title}".`;
    }

    resueltas.push({
      productId: producto.id,
      title: producto.title,
      description: producto.category?.name ?? null,
      pictureUrl: producto.images[0] ?? null,
      quantity: linea.quantity,
      unitPriceCents,
    });
  }

  return resueltas;
}

/** Mensaje para quien crea pedidos mas rapido de lo que compra una persona. */
export const ERROR_DEMASIADOS_PEDIDOS =
  "Registramos varios pedidos seguidos desde tu conexión. Esperá unos minutos y volvé a intentar.";

/**
 * Si hay que frenar la creacion de un pedido por exceso de intentos.
 */
export async function superaLimiteDePedidos(
  ip: string,
  email: string | null,
): Promise<boolean> {
  if (await superaLimite(`pedido:ip:${ip}`, 10, 15 * 60)) return true;

  return email
    ? superaLimite(`pedido:email:${email.toLowerCase()}`, 5, 60 * 60)
    : false;
}

/** Total de los productos del pedido en centavos (sin envío). */
export const totalEnCentavos = (lineas: LineaResuelta[]): number =>
  lineas.reduce((total, linea) => total + linea.unitPriceCents * linea.quantity, 0);
