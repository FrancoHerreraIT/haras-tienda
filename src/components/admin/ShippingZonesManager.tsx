"use client";

import { useState } from "react";
import { MapPin, Pencil, Plus, Power } from "lucide-react";

import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import { useAbmFormModal } from "./useAbmFormModal";
import {
  btnGhost,
  btnPrimary,
  btnSecondary,
  cardClass,
  inputClass,
  labelClass,
} from "./ui";
import {
  createShippingZone,
  toggleShippingZoneActive,
  updateShippingZone,
} from "@/app/admin/envios/actions";

export type ShippingZoneRow = {
  id: string;
  name: string;
  active: boolean;
  sortOrder: number;
};

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${
        active
          ? "border-emerald-200 bg-emerald-50 text-emerald-800"
          : "border-stone-200 bg-stone-100 text-stone-500"
      }`}
    >
      {active ? "Activa" : "Inactiva"}
    </span>
  );
}

export default function ShippingZonesManager({
  rows,
}: {
  rows: ShippingZoneRow[];
}) {
  const form = useAbmFormModal<ShippingZoneRow>({
    create: createShippingZone,
    update: (zone, formData) => updateShippingZone(zone.id, formData),
  });

  const [toggling, setToggling] = useState<ShippingZoneRow | null>(null);

  const { current, isNew } = form;

  const rowActions = (row: ShippingZoneRow) => (
    <>
      <button type="button" onClick={() => form.open(row)} className={btnGhost}>
        <Pencil className="h-3.5 w-3.5" />
        Editar
      </button>
      <button
        type="button"
        onClick={() => setToggling(row)}
        className={`${btnGhost} ${
          row.active
            ? "hover:bg-amber-50 hover:text-amber-800"
            : "hover:bg-emerald-50 hover:text-emerald-800"
        }`}
      >
        <Power className="h-3.5 w-3.5" />
        {row.active ? "Desactivar" : "Activar"}
      </button>
    </>
  );

  return (
    <section>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-xl text-stone-900">
            Zonas de reparto
          </h2>
          <p className="mt-1 text-sm text-stone-500">
            Solo las zonas activas se ofrecen en el checkout. Las zonas no se
            eliminan para conservar el historial de pedidos.
          </p>
        </div>

        <button
          type="button"
          onClick={() => form.open("new")}
          className={`${btnPrimary} w-full shrink-0 sm:w-auto`}
        >
          <Plus className="h-4 w-4" />
          Nueva Zona
        </button>
      </div>

      <div className={`${cardClass} overflow-hidden`}>
        {rows.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <MapPin className="mx-auto h-8 w-8 text-stone-300" />
            <p className="mt-3 text-sm text-stone-500">
              Todavía no cargaste ninguna zona de reparto.
            </p>
            <p className="mt-1 text-xs text-stone-400">
              Agregá al menos una zona activa para habilitar envíos a domicilio.
            </p>
          </div>
        ) : (
          <>
            {/* Mobile: tarjetas */}
            <ul className="divide-y divide-stone-100 lg:hidden">
              {rows.map((row) => (
                <li
                  key={row.id}
                  className={`p-4 ${row.active ? "" : "bg-stone-50/60"}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p
                        className={`font-semibold ${
                          row.active ? "text-stone-800" : "text-stone-500"
                        }`}
                      >
                        {row.name}
                      </p>
                      <p className="mt-0.5 text-xs text-stone-400">
                        Orden: {row.sortOrder}
                      </p>
                    </div>
                    <StatusBadge active={row.active} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1 border-t border-stone-100 pt-3">
                    {rowActions(row)}
                  </div>
                </li>
              ))}
            </ul>

            {/* Desktop: tabla */}
            <div className="hidden overflow-x-auto lg:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-stone-200 bg-stone-50/80">
                  <tr className="text-[11px] tracking-wide text-stone-500">
                    <th className="px-4 py-3 font-semibold">Zona</th>
                    <th className="px-4 py-3 font-semibold">Orden</th>
                    <th className="px-4 py-3 font-semibold">Estado</th>
                    <th className="px-4 py-3 text-right font-semibold">
                      Acciones
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className={
                        row.active
                          ? "hover:bg-stone-50/60"
                          : "bg-stone-50/50 hover:bg-stone-50"
                      }
                    >
                      <td
                        className={`px-4 py-4 font-semibold ${
                          row.active ? "text-stone-800" : "text-stone-500"
                        }`}
                      >
                        {row.name}
                      </td>
                      <td className="px-4 py-4 tabular-nums text-stone-500">
                        {row.sortOrder}
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge active={row.active} />
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex justify-end gap-1">
                          {rowActions(row)}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Alta y edición comparten el mismo formulario */}
      <Modal
        open={form.isOpen}
        onClose={form.requestClose}
        dismissible={form.dismissible}
        title={isNew ? "Nueva Zona" : "Editar Zona"}
        description={
          isNew
            ? "Las zonas nuevas se crean activas y aparecen en el checkout."
            : `Modificando "${current?.name}".`
        }
        size="md"
      >
        <form {...form.formProps} className="space-y-5">
          <div>
            <label htmlFor="name" className={labelClass}>
              Nombre de la zona
            </label>
            <input
              id="name"
              name="name"
              required
              autoFocus
              maxLength={80}
              defaultValue={current?.name ?? ""}
              placeholder="Nueva Córdoba"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor="sortOrder" className={labelClass}>
              Orden <span className="normal-case">(menor aparece primero)</span>
            </label>
            <input
              id="sortOrder"
              name="sortOrder"
              type="number"
              inputMode="numeric"
              step="1"
              min="0"
              max="9999"
              defaultValue={current?.sortOrder ?? 0}
              className={inputClass}
            />
          </div>

          {form.error && (
            <p
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
            >
              {form.error}
            </p>
          )}

          <div className="mt-1 flex flex-col-reverse gap-3 border-t border-stone-200 pt-6 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={form.requestClose}
              className={btnSecondary}
            >
              Cancelar
            </button>
            <button type="submit" className={btnPrimary}>
              {isNew ? "Crear Zona" : "Guardar Cambios"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Confirmar alta o edición */}
      <ConfirmDialog
        {...form.confirmSave}
        layer="top"
        tone="default"
        title={isNew ? "Crear zona" : "Guardar cambios"}
        confirmLabel={isNew ? "Sí, crear" : "Sí, guardar"}
        cancelLabel="Volver al formulario"
        message={
          isNew ? (
            <>Se va a dar de alta una nueva zona de reparto activa.</>
          ) : (
            <>
              Vas a modificar <strong>{current?.name}</strong>. Los pedidos
              anteriores conservan el nombre histórico.
            </>
          )
        }
      />

      {/* Confirmar descarte */}
      <ConfirmDialog
        {...form.confirmDiscard}
        layer="top"
        title="Descartar cambios"
        confirmLabel="Sí, descartar"
        cancelLabel="Seguir editando"
        message={
          <>Tenés cambios sin guardar. Si salís ahora se pierden.</>
        }
      />

      {/* Confirmar activar / desactivar */}
      <ConfirmDialog
        open={toggling !== null}
        onClose={() => setToggling(null)}
        tone="default"
        title={toggling?.active ? "Desactivar zona" : "Activar zona"}
        confirmLabel={toggling?.active ? "Sí, desactivar" : "Sí, activar"}
        message={
          toggling?.active ? (
            <>
              Vas a desactivar <strong>{toggling.name}</strong>. Dejará de
              aparecer en el checkout, pero los pedidos históricos se conservan.
            </>
          ) : (
            <>
              Vas a activar <strong>{toggling?.name}</strong>. Volverá a estar
              disponible para envíos en el checkout.
            </>
          )
        }
        onConfirm={async () => {
          if (!toggling) return;
          try {
            const result = await toggleShippingZoneActive(
              toggling.id,
              !toggling.active,
            );
            return result.error;
          } catch {
            return "No se pudo actualizar la zona. Revisá la sesión y probá de nuevo.";
          }
        }}
      />
    </section>
  );
}
