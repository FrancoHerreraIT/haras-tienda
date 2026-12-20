/**
 * Datos de cobro de la tienda y la regla de descuento por transferencia.
 *
 * Es el unico lugar del proyecto donde estan: cambialos aca y se actualizan el
 * checkout, la pagina de contacto y los mails.
 *
 * El telefono de comprobantes no se escribe aca: sale de STORE_CONTACT
 * (lib/contacto.ts), que es el unico lugar donde vive el WhatsApp de la
 * tienda. Si se duplicara, cambiar el numero dejaria la mitad de las
 * pantallas mandando comprobantes a un telefono viejo.
 *
 * No hay secretos: se puede importar desde un Client Component.
 */
import { STORE_CONTACT } from "@/app/lib/contacto";

/**
 * La cuenta a la que se transfiere.
 *
 * Es una cuenta de Mercado Pago, no un banco tradicional: por eso no hay CBU
 * ni tipo de cuenta, y el identificador largo es un CVU. Con el alias alcanza
 * para transferir desde cualquier billetera o home banking, asi que el CVU
 * queda vacio hasta que el cliente lo pase; mientras este vacio, las pantallas
 * y el mail simplemente no muestran ese renglon.
 */
export const BANK_TRANSFER = {
  banco: "Mercado Pago",
  titular: "Estela Cadario Irma",
  alias: "capricornio13.mp",
  /* `as string` a proposito: sin eso el `as const` le da el tipo literal ""
     y TypeScript da por muerta la rama que lo muestra. */
  cvu: "" as string,
  /** Numero al que el cliente manda el comprobante. */
  comprobante: {
    telefono: STORE_CONTACT.whatsapp.display,
    /** Solo digitos, para el link de WhatsApp. */
    whatsapp: STORE_CONTACT.whatsapp.numero,
  },
} as const;

export const METODO_MERCADOPAGO = "mercadopago";
export const METODO_TRANSFERENCIA = "transferencia";

export type PaymentMethod =
  | typeof METODO_MERCADOPAGO
  | typeof METODO_TRANSFERENCIA;

/**
 * Descuento por pagar con transferencia, en porcentaje entero.
 *
 * Transferir no tiene comision de pasarela: lo que la tienda se ahorra en
 * Mercado Pago vuelve como descuento. Solo aplica a `transferencia`; pagando
 * con MP el total es el subtotal.
 */
export const DESCUENTO_TRANSFERENCIA = 10;

/** Un pedido con descuento y envío repartidos, todo en centavos enteros. */
export interface DesgloseTotal {
  subtotalCents: number;
  descuentoCents: number;
  shippingCostCents: number;
  totalCents: number;
}

/**
 * Reparte el subtotal en descuento + envío + total según el método de pago.
 *
 * El descuento por transferencia aplica **únicamente** sobre el subtotal de
 * los productos, nunca sobre el costo de envío:
 * `total = (subtotal - descuento) + shippingCost`.
 *
 * Trabaja en centavos enteros y **calcula el descuento, no el total**:
 * `subtotal - descuento === totalProductos` vale siempre, que es lo que el
 * cliente verifica con la calculadora del teléfono y lo que tiene que cerrar
 * entre la pantalla, el mail y lo que se guarda en la base.
 */
export function desglosarTotal(
  subtotalCents: number,
  metodo: PaymentMethod,
  shippingCostCents = 0,
): DesgloseTotal {
  /* El subtotal sale de sumar centavos enteros, pero llega de un carrito en
     pesos con decimales: se normaliza antes de repartir. */
  const subtotal = Math.max(0, Math.round(subtotalCents));
  const envio = Math.max(0, Math.round(shippingCostCents));

  const descuentoCents =
    metodo === METODO_TRANSFERENCIA
      ? Math.round((subtotal * DESCUENTO_TRANSFERENCIA) / 100)
      : 0;

  return {
    subtotalCents: subtotal,
    descuentoCents,
    shippingCostCents: envio,
    totalCents: subtotal - descuentoCents + envio,
  };
}

export const PAYMENT_METHODS: Record<
  PaymentMethod,
  { label: string; hint: string }
> = {
  mercadopago: {
    label: "Mercado Pago",
    hint: "Tarjeta, dinero en cuenta o efectivo. Se acredita al instante.",
  },
  transferencia: {
    label: "Transferencia bancaria",
    hint: `${DESCUENTO_TRANSFERENCIA}% de descuento. Te mandamos el alias por mail y reservamos el pedido.`,
  },
};
