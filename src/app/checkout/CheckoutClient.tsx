"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Landmark,
  Lock,
  MapPin,
  MessageCircle,
  Package,
  ShoppingBag,
  Store,
  Truck,
} from "lucide-react";
import { Great_Vibes } from "next/font/google";
import { useCartStore } from "@/store/useCartStore";
import { useHydrated } from "@/app/lib/useHydrated";
import TransferPanel from "@/components/TransferPanel";
import {
  DESCUENTO_TRANSFERENCIA,
  PAYMENT_METHODS,
  desglosarTotal,
  type PaymentMethod,
} from "@/app/lib/paymentConfig";
import {
  DELIVERY_PICKUP,
  DELIVERY_SHIPPING,
  MAX_SHIPPING_ADDRESS,
  MAX_SHIPPING_FLOOR_APT,
  MAX_SHIPPING_NOTES,
  MAX_SHIPPING_TIME_WINDOW,
  OUT_OF_ZONE_VALUE,
  TAX_CONDITIONS,
  cartItemsToCheckoutLines,
  errorDocumentoFacturacion,
  esDni,
  esEmail,
  esTelefono,
  normalizarDocumento,
  retiroDelComprador,
  type CheckoutCustomer,
  type DatosRetiro,
  type DeliveryType,
  type TaxCondition,
} from "@/app/lib/checkout";
import { useMercadoPagoCheckout } from "@/app/lib/useMercadoPagoCheckout";
import { PICKUP_ENABLED_BRANCHES } from "@/app/lib/branches";
import { STORE_CONTACT } from "@/app/lib/contacto";
import { contar } from "@/app/lib/plural";
import { confirmarPedidoPorTransferencia } from "./actions";

const greatVibes = Great_Vibes({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
});

const inputClass =
  "w-full bg-white border border-stone-300 rounded-lg px-4 py-3 text-[15px] text-stone-800 placeholder:text-stone-400 focus:outline-none focus:border-amber-700 focus:ring-2 focus:ring-amber-700/40 transition-all";

const labelClass =
  "block text-[11px] tracking-wide text-stone-500 font-semibold mb-2";

interface ShippingZoneOption {
  id: string;
  name: string;
}

interface CheckoutClientProps {
  shippingCost: number;
  shippingZones: ShippingZoneOption[];
}

interface FieldProps
  extends Omit<React.ComponentPropsWithoutRef<"input">, "id" | "className"> {
  id: string;
  label: string;
  className?: string;
  error?: string;
}

function Field({
  id,
  label,
  className = "",
  error,
  ...inputProps
}: FieldProps) {
  const errorId = `${id}-error`;

  return (
    <div className={className}>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <input
        id={id}
        name={id}
        className={`${inputClass} ${
          error
            ? "border-red-400 focus:border-red-500 focus:ring-red-500/30"
            : ""
        }`}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...inputProps}
      />
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-[12px] text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

interface DatosComprador {
  /* Facturacion */
  razonSocial: string;
  documento: string;
  domicilio: string;
  email: string;
  telefono: string;
  /* Quien retira */
  retiroNombre: string;
  retiroApellido: string;
  retiroDni: string;
  /* Envio a domicilio */
  shippingAddress: string;
  shippingFloorApt: string;
  shippingNotes: string;
  shippingTimeWindow: string;
}

type CampoComprador = keyof DatosComprador;

const ORDEN_DE_LECTURA = [
  "razonSocial",
  "documento",
  "domicilio",
  "email",
  "telefono",
  "retiroPersonal",
  "retiroNombre",
  "retiroApellido",
  "retiroDni",
  "sucursal",
  "shippingZone",
  "shippingAddress",
] as const;

type CampoValidable = (typeof ORDEN_DE_LECTURA)[number];

const DATOS_VACIOS: DatosComprador = {
  razonSocial: "",
  documento: "",
  domicilio: "",
  email: "",
  telefono: "",
  retiroNombre: "",
  retiroApellido: "",
  retiroDni: "",
  shippingAddress: "",
  shippingFloorApt: "",
  shippingNotes: "",
  shippingTimeWindow: "",
};

const CAMPOS_VALIDABLES = new Set<string>(ORDEN_DE_LECTURA);
const ID_SUCURSAL = "sucursal";

function datosDeRetiro(
  datos: DatosComprador,
  retiroPersonal: boolean,
): DatosRetiro | string {
  if (retiroPersonal) {
    return retiroDelComprador(datos.razonSocial, datos.documento);
  }

  return {
    firstName: datos.retiroNombre.trim(),
    lastName: datos.retiroApellido.trim(),
    dni: datos.retiroDni.trim(),
  };
}

export default function CheckoutClient({
  shippingCost,
  shippingZones,
}: CheckoutClientProps) {
  const items = useCartStore((state) => state.items);
  const subtotal = useCartStore((state) => state.getTotalPrice());
  const totalUnidades = useCartStore((state) => state.getTotalItems());
  const mounted = useHydrated();
  const clearCart = useCartStore((state) => state.clearCart);
  const router = useRouter();

  const [metodoPago, setMetodoPago] = useState<PaymentMethod>("mercadopago");
  const esTransferencia = metodoPago === "transferencia";

  const [deliveryType, setDeliveryType] =
    useState<DeliveryType>(DELIVERY_PICKUP);
  const esEnvio = deliveryType === DELIVERY_SHIPPING;

  const { handlePayment, isLoading, error: errorPago } =
    useMercadoPagoCheckout();

  const [datos, setDatos] = useState<DatosComprador>(DATOS_VACIOS);
  const [condicionIva, setCondicionIva] =
    useState<TaxCondition>("consumidor_final");
  const [retiroPersonal, setRetiroPersonal] = useState(true);

  /* Si hay una sola sucursal habilitada (Homa Mall), arranca preseleccionada. */
  const [sucursal, setSucursal] = useState(
    PICKUP_ENABLED_BRANCHES.length === 1
      ? PICKUP_ENABLED_BRANCHES[0].id
      : "",
  );
  const [shippingZone, setShippingZone] = useState("");
  const isOutOfZone = esEnvio && shippingZone === OUT_OF_ZONE_VALUE;

  const [errores, setErrores] = useState<
    Partial<Record<CampoValidable, string>>
  >({});

  const [confirmando, iniciarConfirmacion] = useTransition();
  const [errorTransferencia, setErrorTransferencia] = useState<string | null>(
    null,
  );

  const limpiarError = (campo: CampoValidable) =>
    setErrores((previos) =>
      previos[campo] ? { ...previos, [campo]: undefined } : previos,
    );

  const actualizar =
    (campo: CampoComprador) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const valor = e.target.value;
      setDatos((previos) => ({ ...previos, [campo]: valor }));
      if (CAMPOS_VALIDABLES.has(campo)) {
        limpiarError(campo as CampoValidable);
      }
      if (campo === "razonSocial" || campo === "documento") {
        limpiarError("retiroPersonal");
      }
    };

  const cambiarTipoEntrega = (tipo: DeliveryType) => {
    setDeliveryType(tipo);
    setErrores((previos) => ({
      ...previos,
      retiroPersonal: undefined,
      retiroNombre: undefined,
      retiroApellido: undefined,
      retiroDni: undefined,
      sucursal: undefined,
      shippingZone: undefined,
      shippingAddress: undefined,
    }));
  };

  const elegirSucursal = (id: string) => {
    setSucursal(id);
    limpiarError("sucursal");
  };

  const elegirZona = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setShippingZone(e.target.value);
    limpiarError("shippingZone");
  };

  const elegirCondicionIva = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setCondicionIva(e.target.value as TaxCondition);
    limpiarError("documento");
  };

  const cambiarRetiroPersonal = (e: React.ChangeEvent<HTMLInputElement>) => {
    setRetiroPersonal(e.target.checked);
    limpiarError("retiroPersonal");
  };

  const validar = (): CheckoutCustomer | null => {
    const nuevos: Partial<Record<CampoValidable, string>> = {};

    if (datos.razonSocial.trim() === "") {
      nuevos.razonSocial = "Ingresá tu nombre y apellido o la razón social.";
    }

    const errorDocumento = errorDocumentoFacturacion(
      datos.documento,
      condicionIva,
    );
    if (errorDocumento) nuevos.documento = errorDocumento;

    if (datos.domicilio.trim() === "") {
      nuevos.domicilio = "Ingresá el domicilio de facturación.";
    }

    if (datos.email.trim() === "") {
      nuevos.email = "Ingresá tu email.";
    } else if (!esEmail(datos.email.trim())) {
      nuevos.email = "Revisá el email: no parece una dirección válida.";
    }

    if (datos.telefono.trim() === "") {
      nuevos.telefono = "Ingresá un teléfono de contacto.";
    } else if (!esTelefono(datos.telefono.trim())) {
      nuevos.telefono =
        "Revisá el teléfono: solo números, con o sin código de área.";
    }

    let retiroValido: DatosRetiro | null = null;

    if (deliveryType === DELIVERY_PICKUP) {
      const retiro = datosDeRetiro(datos, retiroPersonal);

      if (retiroPersonal) {
        if (
          typeof retiro === "string" &&
          !nuevos.razonSocial &&
          !nuevos.documento
        ) {
          nuevos.retiroPersonal = retiro;
        } else if (typeof retiro !== "string") {
          retiroValido = retiro;
        }
      } else if (typeof retiro !== "string") {
        if (retiro.firstName === "") {
          nuevos.retiroNombre = "Ingresá el nombre de quién retira.";
        }
        if (retiro.lastName === "") {
          nuevos.retiroApellido = "Ingresá el apellido de quién retira.";
        }
        if (retiro.dni === "") {
          nuevos.retiroDni = "Ingresá el DNI de quién retira.";
        } else if (!esDni(normalizarDocumento(retiro.dni) ?? "")) {
          nuevos.retiroDni = "Revisá el DNI: tiene 7 u 8 números.";
        }
        if (!nuevos.retiroNombre && !nuevos.retiroApellido && !nuevos.retiroDni) {
          retiroValido = retiro;
        }
      }

      if (sucursal === "") {
        nuevos.sucursal = "Elegí en qué sucursal vas a retirar el pedido.";
      }
    } else {
      if (shippingZone === "") {
        nuevos.shippingZone = "Elegí tu barrio o zona de entrega.";
      } else if (shippingZone === OUT_OF_ZONE_VALUE) {
        nuevos.shippingZone =
          "Por el momento no llegamos a esa zona. Elegí retiro por Homa Mall.";
      } else if (datos.shippingAddress.trim() === "") {
        nuevos.shippingAddress =
          "Ingresá la dirección de entrega (calle y altura).";
      }
    }

    setErrores(nuevos);

    const primerError = ORDEN_DE_LECTURA.find((campo) => nuevos[campo]);

    if (primerError) {
      document.getElementById(primerError)?.focus();
      return null;
    }

    const base: CheckoutCustomer = {
      name: datos.razonSocial.trim(),
      email: datos.email.trim(),
      phone: datos.telefono.trim(),
      taxId: datos.documento.trim(),
      taxCondition: condicionIva,
      billingAddress: datos.domicilio.trim(),
      deliveryType,
    };

    if (deliveryType === DELIVERY_PICKUP) {
      if (!retiroValido) return null;
      return {
        ...base,
        pickupFirstName: retiroValido.firstName,
        pickupLastName: retiroValido.lastName,
        pickupDni: retiroValido.dni,
        pickupBranch: sucursal,
      };
    }

    return {
      ...base,
      shippingZone,
      shippingAddress: datos.shippingAddress.trim(),
      shippingFloorApt: datos.shippingFloorApt.trim() || undefined,
      shippingNotes: datos.shippingNotes.trim() || undefined,
      shippingTimeWindow: datos.shippingTimeWindow.trim() || undefined,
    };
  };

  const iniciarPago = () => {
    if (isOutOfZone) return;
    const cliente = validar();
    if (!cliente) return;
    void handlePayment(cliente);
  };

  const confirmarTransferencia = () => {
    if (isOutOfZone) return;
    const cliente = validar();
    if (!cliente) return;

    setErrorTransferencia(null);

    const delCarrito = useCartStore.getState().items;

    if (delCarrito.length === 0) {
      setErrorTransferencia("Tu carrito está vacío.");
      return;
    }

    iniciarConfirmacion(async () => {
      const resultado = await confirmarPedidoPorTransferencia({
        items: cartItemsToCheckoutLines(delCarrito),
        customer: cliente,
      });

      if (!resultado.ok) {
        setErrorTransferencia(resultado.error);
        return;
      }

      clearCart();
      router.push(`/checkout/transferencia/${resultado.orderId}`);
    });
  };

  const retiroAutocompletado = retiroDelComprador(
    datos.razonSocial,
    datos.documento,
  );

  /* El descuento por transferencia aplica ÚNICAMENTE sobre el subtotal de
     productos, nunca sobre el costo de envío (misma regla que el servidor). */
  const subtotalCents = mounted ? Math.round(subtotal * 100) : 0;
  const envioCents = mounted && esEnvio ? Math.round(shippingCost * 100) : 0;
  const { descuentoCents, totalCents } = desglosarTotal(
    subtotalCents,
    metodoPago,
    envioCents,
  );

  const descuento = descuentoCents / 100;
  const total = totalCents / 100;

  const ocupado = esTransferencia ? confirmando : isLoading;
  const botonDeshabilitado = ocupado || isOutOfZone;
  const mensajeError = esTransferencia ? errorTransferencia : errorPago;

  return (
    <div className="min-h-screen bg-stone-50 text-stone-800">
      <header className="bg-[#1C1A19] text-stone-100">
        <div className="w-full px-4 md:px-12 lg:px-24 xl:px-32 py-4 sm:py-5 flex items-center justify-between gap-3 sm:gap-6">
          <Link href="/" className="shrink-0 leading-none">
            <span
              className={`${greatVibes.className} block text-2xl md:text-3xl text-stone-50`}
            >
              Haras del Este
            </span>
          </Link>
        </div>
      </header>

      <main className="w-full px-4 md:px-12 lg:px-24 xl:px-32 py-8 sm:py-10 md:py-14">
        <Link
          href="/"
          className="inline-flex items-center gap-2 py-3 text-sm text-stone-500 hover:text-amber-800 transition-colors mb-5 sm:mb-8"
        >
          <ArrowLeft className="w-4 h-4" />
          Seguir comprando
        </Link>

        <h1 className="font-[family-name:var(--font-display)] text-2xl sm:text-3xl md:text-4xl text-stone-900 mb-2">
          Finalizar compra
        </h1>
        <span className="block w-14 h-px bg-amber-800 mb-10" />

        <div className="flex flex-col lg:flex-row gap-8 xl:gap-12 items-start">
          {/* ---------- Columna izquierda: formulario ---------- */}
          <form
            onSubmit={(e) => e.preventDefault()}
            className="w-full lg:flex-1 space-y-6"
          >
            {/* Bloque 1: datos de facturación */}
            <section className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-1">
                Datos de facturación
              </h2>
              <p className="text-sm text-stone-500 mb-6">
                La factura sale a este nombre. Te enviamos el seguimiento del
                pedido al correo.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                <Field
                  id="razonSocial"
                  value={datos.razonSocial}
                  onChange={actualizar("razonSocial")}
                  error={errores.razonSocial}
                  label="Nombre y apellido o razón social"
                  placeholder="Juan Pérez"
                  autoComplete="name"
                  maxLength={120}
                  className="sm:col-span-2"
                />
                <Field
                  id="documento"
                  value={datos.documento}
                  onChange={actualizar("documento")}
                  error={errores.documento}
                  label="DNI o CUIT"
                  inputMode="numeric"
                  placeholder="30 123 456 o 20-30123456-7"
                  maxLength={20}
                />

                <div>
                  <label htmlFor="condicionIva" className={labelClass}>
                    Condición frente al IVA
                  </label>
                  <select
                    id="condicionIva"
                    name="condicionIva"
                    value={condicionIva}
                    onChange={elegirCondicionIva}
                    className={`${inputClass} appearance-auto`}
                  >
                    {(Object.keys(TAX_CONDITIONS) as TaxCondition[]).map(
                      (clave) => (
                        <option key={clave} value={clave}>
                          {TAX_CONDITIONS[clave]}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <Field
                  id="domicilio"
                  value={datos.domicilio}
                  onChange={actualizar("domicilio")}
                  error={errores.domicilio}
                  label="Domicilio de facturación"
                  placeholder="Av. Colón 1234, Córdoba"
                  autoComplete="street-address"
                  maxLength={200}
                  className="sm:col-span-2"
                />

                <Field
                  id="email"
                  value={datos.email}
                  onChange={actualizar("email")}
                  error={errores.email}
                  label="Email"
                  type="email"
                  placeholder="tunombre@correo.com"
                  autoComplete="email"
                />
                <Field
                  id="telefono"
                  value={datos.telefono}
                  onChange={actualizar("telefono")}
                  error={errores.telefono}
                  label="Teléfono"
                  type="tel"
                  placeholder="351 000 0000"
                  autoComplete="tel"
                />
              </div>
            </section>

            {/* Bloque 2: modalidad de entrega */}
            <section className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-1">
                Forma de entrega
              </h2>
              <p className="text-sm text-stone-500 mb-6">
                Elegí si retirás sin cargo por Homa Mall o si te lo enviamos a
                domicilio.
              </p>

              <div
                role="radiogroup"
                aria-label="Forma de entrega"
                className="grid grid-cols-1 sm:grid-cols-2 gap-4"
              >
                <label
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    !esEnvio
                      ? "border-[#8B5A2B] bg-[#8B5A2B]/5 ring-2 ring-[#8B5A2B]/20"
                      : "border-stone-200 hover:border-stone-300"
                  }`}
                >
                  <span className="flex items-start gap-3">
                    <input
                      type="radio"
                      name="deliveryType"
                      value={DELIVERY_PICKUP}
                      checked={!esEnvio}
                      onChange={() => cambiarTipoEntrega(DELIVERY_PICKUP)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#8B5A2B]"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-stone-800">
                        <Store className="h-4 w-4 shrink-0 text-amber-800" />
                        Retiro en sucursal
                      </span>
                      <span className="mt-1 block text-xs font-medium text-green-700">
                        Sin cargo
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-stone-500">
                        Únicamente por sucursal Homa Mall.
                      </span>
                    </span>
                  </span>
                </label>

                <label
                  className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                    esEnvio
                      ? "border-[#8B5A2B] bg-[#8B5A2B]/5 ring-2 ring-[#8B5A2B]/20"
                      : "border-stone-200 hover:border-stone-300"
                  }`}
                >
                  <span className="flex items-start gap-3">
                    <input
                      type="radio"
                      name="deliveryType"
                      value={DELIVERY_SHIPPING}
                      checked={esEnvio}
                      onChange={() => cambiarTipoEntrega(DELIVERY_SHIPPING)}
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#8B5A2B]"
                    />
                    <span className="min-w-0">
                      <span className="flex items-center gap-1.5 text-sm font-semibold text-stone-800">
                        <Truck className="h-4 w-4 shrink-0 text-amber-800" />
                        Envío a domicilio
                      </span>
                      <span className="mt-1 block text-xs font-semibold text-stone-700 tabular-nums">
                        $ {shippingCost.toLocaleString("es-AR")}
                      </span>
                      <span className="mt-0.5 block text-xs leading-relaxed text-stone-500">
                        Disponible en barrios y zonas habilitadas.
                      </span>
                    </span>
                  </span>
                </label>
              </div>
            </section>

            {/* Bloque 3A: retiro en sucursal */}
            {!esEnvio ? (
              <>
                <section className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
                  <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-1">
                    Quién retira
                  </h2>
                  <p className="text-sm text-stone-500 mb-6">
                    Quien pase a buscar el pedido tiene que presentar este DNI.
                  </p>

                  <label
                    htmlFor="retiroPersonal"
                    className="flex cursor-pointer items-start gap-3"
                  >
                    <input
                      id="retiroPersonal"
                      type="checkbox"
                      checked={retiroPersonal}
                      onChange={cambiarRetiroPersonal}
                      aria-invalid={errores.retiroPersonal ? true : undefined}
                      aria-describedby={
                        errores.retiroPersonal
                          ? "retiroPersonal-error"
                          : undefined
                      }
                      className="mt-0.5 h-5 w-5 shrink-0 accent-[#8B5A2B]"
                    />
                    <span className="text-sm font-semibold text-stone-800">
                      Retiro mi pedido personalmente
                    </span>
                  </label>

                  {errores.retiroPersonal && (
                    <p
                      id="retiroPersonal-error"
                      role="alert"
                      className="mt-2 text-[12px] text-red-700"
                    >
                      {errores.retiroPersonal}
                    </p>
                  )}

                  {retiroPersonal ? (
                    <p className="mt-4 rounded-lg bg-stone-50 px-4 py-3 text-sm text-stone-600">
                      {typeof retiroAutocompletado === "string"
                        ? "Usamos tu nombre y documento de los datos de facturación."
                        : `Retira ${retiroAutocompletado.firstName} ${retiroAutocompletado.lastName} · DNI ${retiroAutocompletado.dni}`}
                    </p>
                  ) : (
                    <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <Field
                        id="retiroNombre"
                        value={datos.retiroNombre}
                        onChange={actualizar("retiroNombre")}
                        error={errores.retiroNombre}
                        label="Nombre"
                        placeholder="Juan"
                        autoComplete="off"
                        maxLength={120}
                      />
                      <Field
                        id="retiroApellido"
                        value={datos.retiroApellido}
                        onChange={actualizar("retiroApellido")}
                        error={errores.retiroApellido}
                        label="Apellido"
                        placeholder="Pérez"
                        autoComplete="off"
                        maxLength={120}
                      />
                      <Field
                        id="retiroDni"
                        value={datos.retiroDni}
                        onChange={actualizar("retiroDni")}
                        error={errores.retiroDni}
                        label="DNI"
                        inputMode="numeric"
                        placeholder="30 123 456"
                        maxLength={12}
                        className="sm:col-span-2"
                      />
                    </div>
                  )}
                </section>

                <section className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
                  <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-1">
                    Sucursal de retiro
                  </h2>
                  <p className="text-sm text-stone-500 mb-6">
                    El retiro de compras web se realiza únicamente por nuestra
                    sucursal habilitada.
                  </p>

                  <div
                    id={ID_SUCURSAL}
                    role="radiogroup"
                    tabIndex={-1}
                    aria-label="Sucursal de retiro"
                    aria-invalid={errores.sucursal ? true : undefined}
                    aria-describedby={
                      errores.sucursal ? `${ID_SUCURSAL}-error` : undefined
                    }
                    className="grid grid-cols-1 sm:grid-cols-2 gap-4 focus:outline-none"
                  >
                    {PICKUP_ENABLED_BRANCHES.map((opcion) => {
                      const seleccionada = sucursal === opcion.id;
                      return (
                        <label
                          key={opcion.id}
                          className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                            seleccionada
                              ? "border-[#8B5A2B] bg-[#8B5A2B]/5 ring-2 ring-[#8B5A2B]/20"
                              : errores.sucursal
                                ? "border-red-300 hover:border-red-400"
                                : "border-stone-200 hover:border-stone-300"
                          }`}
                        >
                          <span className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="pickupBranch"
                              value={opcion.id}
                              checked={seleccionada}
                              onChange={() => elegirSucursal(opcion.id)}
                              className="mt-0.5 h-5 w-5 shrink-0 accent-[#8B5A2B]"
                            />
                            <span className="min-w-0">
                              <span className="block text-sm font-semibold text-stone-800">
                                {opcion.nombre}
                              </span>
                              <span className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-stone-500">
                                <MapPin
                                  className="mt-0.5 h-3 w-3 shrink-0 text-amber-800"
                                  strokeWidth={1.75}
                                />
                                {opcion.direccion}
                              </span>
                              <span className="mt-1 block text-[11px] text-stone-400">
                                {opcion.horario}
                              </span>
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  {errores.sucursal && (
                    <p
                      id={`${ID_SUCURSAL}-error`}
                      role="alert"
                      className="mt-3 text-[12px] text-red-700"
                    >
                      {errores.sucursal}
                    </p>
                  )}
                </section>
              </>
            ) : (
              /* Bloque 3B: envío a domicilio */
              <section className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
                <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-1">
                  Datos de envío
                </h2>
                <p className="text-sm text-stone-500 mb-6">
                  Seleccioná tu barrio o zona para confirmar cobertura y
                  completá la dirección de entrega.
                </p>

                <div className="space-y-5">
                  <div>
                    <label htmlFor="shippingZone" className={labelClass}>
                      Barrio / Zona de entrega
                    </label>
                    <select
                      id="shippingZone"
                      name="shippingZone"
                      value={shippingZone}
                      onChange={elegirZona}
                      aria-invalid={errores.shippingZone ? true : undefined}
                      aria-describedby={
                        errores.shippingZone ? "shippingZone-error" : undefined
                      }
                      className={`${inputClass} appearance-auto ${
                        errores.shippingZone
                          ? "border-red-400 focus:border-red-500 focus:ring-red-500/30"
                          : ""
                      }`}
                    >
                      <option value="">Seleccioná tu barrio o zona...</option>
                      {shippingZones.map((zone) => (
                        <option key={zone.id} value={zone.id}>
                          {zone.name}
                        </option>
                      ))}
                      <option value={OUT_OF_ZONE_VALUE}>
                        Otro barrio / Fuera de lista
                      </option>
                    </select>
                    {errores.shippingZone && !isOutOfZone && (
                      <p
                        id="shippingZone-error"
                        role="alert"
                        className="mt-1.5 text-[12px] text-red-700"
                      >
                        {errores.shippingZone}
                      </p>
                    )}
                  </div>

                  {isOutOfZone ? (
                    <div
                      role="alert"
                      className="rounded-xl border border-amber-300 bg-amber-50 p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-800 mt-0.5" />
                        <div className="space-y-2 text-sm text-amber-950">
                          <p className="leading-relaxed">
                            Por el momento no llegamos a tu zona. Podés elegir
                            retiro por Homa Mall sin cargo o escribirnos por
                            WhatsApp para coordinar un envío especial.
                          </p>
                          <div className="flex flex-wrap gap-3 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                cambiarTipoEntrega(DELIVERY_PICKUP)
                              }
                              className="inline-flex items-center gap-1.5 rounded-lg bg-[#8B5A2B] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#6b4421] transition-colors"
                            >
                              <Store className="h-3.5 w-3.5" />
                              Cambiar a retiro en Homa Mall
                            </button>
                            <a
                              href={STORE_CONTACT.whatsapp.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-800/30 bg-white px-3.5 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100/60 transition-colors"
                            >
                              <MessageCircle className="h-3.5 w-3.5" />
                              Escribir por WhatsApp
                            </a>
                          </div>
                        </div>
                      </div>
                      <p className="border-t border-amber-200 pt-2.5 text-[11px] leading-relaxed text-amber-900/80">
                        Si se selecciona una zona fuera de cobertura, el envío
                        será cancelado y podrás retirar por Homa Mall o
                        solicitar el reembolso por Mercado Pago.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                      <Field
                        id="shippingAddress"
                        value={datos.shippingAddress}
                        onChange={actualizar("shippingAddress")}
                        error={errores.shippingAddress}
                        label="Dirección (calle y altura)"
                        placeholder="Bv. San Juan 450"
                        autoComplete="street-address"
                        maxLength={MAX_SHIPPING_ADDRESS}
                        className="sm:col-span-2"
                      />
                      <Field
                        id="shippingFloorApt"
                        value={datos.shippingFloorApt}
                        onChange={actualizar("shippingFloorApt")}
                        label="Piso / Depto (opcional)"
                        placeholder="3° B"
                        maxLength={MAX_SHIPPING_FLOOR_APT}
                      />
                      <Field
                        id="shippingTimeWindow"
                        value={datos.shippingTimeWindow}
                        onChange={actualizar("shippingTimeWindow")}
                        label="Franja horaria preferida (opcional)"
                        placeholder="Ej: de 14 a 18 h"
                        maxLength={MAX_SHIPPING_TIME_WINDOW}
                      />
                      <Field
                        id="shippingNotes"
                        value={datos.shippingNotes}
                        onChange={actualizar("shippingNotes")}
                        label="Referencias (opcional)"
                        placeholder="Ej: portón negro, timbre 2"
                        maxLength={MAX_SHIPPING_NOTES}
                        className="sm:col-span-2"
                      />
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Forma de pago */}
            <section className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-1">
                Forma de pago
              </h2>
              <p className="text-sm text-stone-500 mb-6">
                Elegí cómo querés abonar tu pedido.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {(Object.keys(PAYMENT_METHODS) as PaymentMethod[]).map(
                  (key) => {
                    const seleccionado = metodoPago === key;
                    return (
                      <label
                        key={key}
                        className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                          seleccionado
                            ? "border-[#8B5A2B] bg-[#8B5A2B]/5 ring-2 ring-[#8B5A2B]/20"
                            : "border-stone-200 hover:border-stone-300"
                        }`}
                      >
                        <span className="flex items-start gap-3">
                          <input
                            type="radio"
                            name="metodoPago"
                            value={key}
                            checked={seleccionado}
                            onChange={() => setMetodoPago(key)}
                            className="mt-0.5 h-5 w-5 shrink-0 accent-[#8B5A2B]"
                          />
                          <span>
                            <span className="block text-sm font-semibold text-stone-800">
                              {PAYMENT_METHODS[key].label}
                            </span>
                            <span className="mt-0.5 block text-xs leading-relaxed text-stone-500">
                              {PAYMENT_METHODS[key].hint}
                            </span>
                          </span>
                        </span>
                      </label>
                    );
                  },
                )}
              </div>

              {esTransferencia && <TransferPanel />}
            </section>
          </form>

          {/* ---------- Columna derecha: resumen ---------- */}
          <aside className="w-full lg:w-[400px] xl:w-[440px] shrink-0 lg:sticky lg:top-8">
            <div className="bg-white border border-stone-200 rounded-xl shadow-sm shadow-stone-200/50 p-5 sm:p-6 md:p-8">
              <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900 mb-6">
                Resumen de compra
              </h2>

              {!mounted ? (
                <div className="space-y-4" aria-hidden>
                  {[0, 1].map((i) => (
                    <div key={i} className="flex gap-4 animate-pulse">
                      <div className="w-16 h-16 rounded-lg bg-stone-100 shrink-0" />
                      <div className="flex-1 space-y-2 pt-1">
                        <div className="h-3 bg-stone-100 rounded w-3/4" />
                        <div className="h-3 bg-stone-100 rounded w-1/3" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : items.length === 0 ? (
                <div className="text-center py-10 text-stone-400">
                  <ShoppingBag
                    className="w-10 h-10 mx-auto mb-3"
                    strokeWidth={1}
                  />
                  <p className="text-sm text-stone-500 mb-5">
                    Tu carrito está vacío.
                  </p>
                  <Link
                    href="/productos"
                    className="inline-block bg-[#8B5A2B] hover:bg-[#6b4421] text-[#F7F5F0] font-semibold tracking-wide text-xs px-7 py-3 rounded-lg transition-colors"
                  >
                    Ver productos
                  </Link>
                </div>
              ) : (
                <>
                  <ul className="space-y-5 max-h-[340px] overflow-y-auto pr-1">
                    {items.map((item) => (
                      <li key={item.id} className="flex gap-4">
                        <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-stone-100 bg-[#F7F5F0]">
                          {item.imageUrl ? (
                            <Image
                              src={item.imageUrl}
                              alt={item.title}
                              fill
                              sizes="64px"
                              className="object-cover"
                            />
                          ) : (
                            <Package
                              className="w-7 h-7 text-stone-300"
                              strokeWidth={1}
                            />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <h3 className="text-[13px] font-semibold text-stone-900 leading-snug line-clamp-2">
                            {item.title}
                          </h3>
                          <p className="mt-1 text-xs text-stone-500 tabular-nums">
                            $ {item.price.toLocaleString("es-AR")} c/u
                            <span className="mx-1 text-stone-300">·</span>
                            <span className="font-semibold text-stone-600">
                              x {item.quantity}
                            </span>
                          </p>
                        </div>

                        <span className="text-sm font-semibold text-stone-900 whitespace-nowrap tabular-nums">
                          ${" "}
                          {(item.price * item.quantity).toLocaleString("es-AR")}
                        </span>
                      </li>
                    ))}
                  </ul>

                  {/* Totales */}
                  <div className="border-t border-stone-200 mt-6 pt-6 space-y-3">
                    <div className="flex justify-between text-sm">
                      <span className="text-stone-500">
                        Subtotal ({contar(totalUnidades, "producto")})
                      </span>
                      <span className="text-stone-800 tabular-nums">
                        $ {subtotal.toLocaleString("es-AR")}
                      </span>
                    </div>

                    {descuento > 0 && (
                      <div className="flex justify-between text-[13px]">
                        <span className="font-medium text-green-700">
                          Descuento transferencia ({DESCUENTO_TRANSFERENCIA}% en
                          productos)
                        </span>
                        <span className="font-semibold text-green-700 tabular-nums">
                          − $ {descuento.toLocaleString("es-AR")}
                        </span>
                      </div>
                    )}

                    <div className="flex justify-between text-sm">
                      <span className="text-stone-500">
                        {esEnvio ? "Envío a domicilio" : "Retiro en sucursal"}
                      </span>
                      <span
                        className={`tabular-nums ${
                          esEnvio
                            ? "text-stone-800"
                            : "font-medium text-green-700"
                        }`}
                      >
                        {esEnvio
                          ? `$ ${shippingCost.toLocaleString("es-AR")}`
                          : "Sin cargo"}
                      </span>
                    </div>

                    <div className="flex justify-between items-baseline border-t border-stone-200 pt-4 mt-4">
                      <span className="text-[11px] tracking-wide text-stone-500 font-semibold">
                        Total
                      </span>
                      <span className="font-[family-name:var(--font-display)] text-3xl text-stone-900 tabular-nums">
                        $ {total.toLocaleString("es-AR")}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={
                      esTransferencia ? confirmarTransferencia : iniciarPago
                    }
                    disabled={botonDeshabilitado}
                    aria-busy={ocupado}
                    className={`w-full mt-7 active:scale-[0.99] text-white font-bold py-4 rounded-lg text-[15px] transition-all shadow-sm disabled:opacity-60 disabled:cursor-not-allowed disabled:active:scale-100 ${
                      esTransferencia
                        ? "bg-[#8B5A2B] hover:bg-[#6b4421]"
                        : "bg-[#009EE3] hover:bg-[#0089C7]"
                    }`}
                  >
                    {isOutOfZone
                      ? "Zona fuera de cobertura"
                      : esTransferencia
                        ? confirmando
                          ? "Confirmando pedido..."
                          : "Confirmar pedido"
                        : isLoading
                          ? "Redirigiendo a Mercado Pago..."
                          : "Pagar con Mercado Pago"}
                  </button>

                  {mensajeError && (
                    <p
                      role="alert"
                      className="mt-3 text-[13px] text-red-700 text-center"
                    >
                      {mensajeError}
                    </p>
                  )}

                  <p className="flex items-center justify-center gap-1.5 text-[11px] text-stone-400 mt-4">
                    {esTransferencia ? (
                      <>
                        <Landmark className="w-3 h-3" />
                        Te enviamos el alias por mail y reservamos el pedido
                      </>
                    ) : (
                      <>
                        <Lock className="w-3 h-3" />
                        Pago procesado de forma segura
                      </>
                    )}
                  </p>
                </>
              )}
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
