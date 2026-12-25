"use client";

import { CalendarPlus, Check } from "lucide-react";
import { useTranslations } from "use-intl";

import type { TareaSinFecha } from "@/lib/calendario/fuentes";
import Confirmar from "../negocio/Confirmar";

/**
 * Las tareas que EOS anotó pero no tienen día.
 *
 * "Tengo que llamar al proveedor", dicho sin cuándo, queda guardado pero no cae en
 * ningún casillero del calendario. Sin esta lista sería una tarea que la persona
 * creyó anotada y que nadie va a volver a ver. Acá se resuelve con lo que hace
 * falta: ponerle un día, marcarla hecha o borrarla.
 */
export default function SinFecha({
  tareas,
  ocupado,
  onPonerFecha,
  onHecho,
  onBorrar,
}: {
  tareas: TareaSinFecha[];
  ocupado: string | null;
  onPonerFecha: (t: TareaSinFecha) => void;
  onHecho: (t: TareaSinFecha) => void;
  onBorrar: (t: TareaSinFecha) => void;
}) {
  const t = useTranslations("agenda");
  const tc = useTranslations("common.acciones");

  if (tareas.length === 0) return null;

  return (
    <div className="card">
      <div className="card-title">{t("sin_fecha.titulo")}</div>
      <div className="card-sub">
        {t("sin_fecha.explica", { cantidad: tareas.length })}
      </div>

      <ul className="cal-lista compacta">
        {tareas.map((tarea) => (
          <li key={tarea.id} className="cal-sinfecha">
            <div className="cal-sinfecha-texto">
              <span className="cal-salto-titulo">{tarea.titulo}</span>
              {tarea.detalle && <small>{tarea.detalle}</small>}
            </div>
            <div className="cal-item-acciones">
              <button type="button" className="chip" disabled={ocupado === tarea.id} onClick={() => onPonerFecha(tarea)}>
                <CalendarPlus size={12} /> {t("sin_fecha.poner")}
              </button>
              <button type="button" className="chip" disabled={ocupado === tarea.id} onClick={() => onHecho(tarea)}>
                <Check size={12} /> {t("evento.hecho")}
              </button>
              <Confirmar
                etiqueta={tc("borrar")}
                consecuencia={t("sin_fecha.borra", { titulo: tarea.titulo })}
                confirmar={t("sin_fecha.borrar")}
                peligro
                ocupado={ocupado === tarea.id}
                onConfirmar={() => onBorrar(tarea)}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
