"use client";

import { useState, useTransition } from "react";
import { Check, Truck } from "lucide-react";

import { updateShippingCost } from "@/app/admin/envios/actions";
import {
  btnPrimary,
  cardClass,
  formatARS,
  inputClass,
  labelClass,
} from "./ui";

type ShippingSettingsFormProps = {
  initialCost: number;
  hasSavedSettings: boolean;
};

export default function ShippingSettingsForm({
  initialCost,
  hasSavedSettings,
}: ShippingSettingsFormProps) {
  const [cost, setCost] = useState(String(Math.round(initialCost)));
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isPending, startTransition] = useTransition();

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setSaved(false);

    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      try {
        const result = await updateShippingCost(formData);
        if (result.error) {
          setError(result.error);
          return;
        }
        setSaved(true);
      } catch {
        setError("No se pudo guardar el costo de envío. Revisá la sesión.");
      }
    });
  };

  return (
    <section className={`${cardClass} p-5 sm:p-6`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900">
            Costo de envío
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            Tarifa fija en pesos para los pedidos con envío a domicilio.
          </p>
        </div>
        <span className="hidden rounded-lg bg-[#8B5A2B]/10 p-2 text-[#8B5A2B] sm:inline-flex">
          <Truck className="h-4 w-4" />
        </span>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-5 flex flex-col gap-4 sm:flex-row sm:items-end"
      >
        <div className="w-full sm:max-w-xs">
          <label htmlFor="shippingCost" className={labelClass}>
            Costo fijo (ARS)
          </label>
          <input
            id="shippingCost"
            name="shippingCost"
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            required
            value={cost}
            onChange={(e) => {
              setCost(e.target.value);
              setError(null);
              setSaved(false);
            }}
            placeholder="5000"
            className={inputClass}
          />
        </div>

        <button
          type="submit"
          disabled={isPending}
          className={`${btnPrimary} w-full sm:w-auto`}
        >
          {isPending ? "Guardando..." : "Guardar costo"}
        </button>
      </form>

      <p className="mt-3 text-xs text-stone-400">
        Valor actual:{" "}
        <strong className="font-semibold text-stone-600">
          {formatARS(initialCost)}
        </strong>
        {!hasSavedSettings && " (valor por defecto, todavía sin guardar en base)"}
      </p>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {saved && (
        <p
          role="status"
          className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          <Check className="h-4 w-4 shrink-0" />
          Costo de envío actualizado.
        </p>
      )}
    </section>
  );
}
