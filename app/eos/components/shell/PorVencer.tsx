"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaDeSemana } from "@/lib/eos/fecha-corta";
import type { Etapa, Vencimiento } from "@/lib/finanzas/vencimientos";
import type { Espacio, SeccionId } from "../espacios";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import { useNombre } from "../regional/useFrases";
import { Grupo, VerTodos } from "./piezas";
import { useShell } from "./ShellContext";

const ETAPAS: { clave: Etapa; titulo: "hoy" | "tres_dias" | "semana" }[] = [
  { clave: "hoy", titulo: "hoy" },
  { clave: "72_horas", titulo: "tres_dias" },
  { clave: "7_dias", titulo: "semana" },
];

/** Dónde se paga o se corrige cada cosa. En el negocio, lo único que se edita acá son los fijos. */
function dondeEsta(v: Vencimiento, espacio: Espacio): [SeccionId, string] {
  if (espacio === "negocio") return ["compras", "fijos"];
  if (v.origen === "fijo") return ["pagos", "fijos"];
  return ["cuentas", v.origen === "tarjeta" ? "tarjetas" : "deudas"];
}

/** Lo que vence en siete días, agrupado igual que los avisos que manda EOS. */
export default function PorVencer({ espacio }: { espacio: Espacio }) {
  const t = useTranslations("inicio.vencer");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const f = useFormato();
  const nombrar = useNombre();
  const { irA } = useShell();
  const [lista, setLista] = useState<Vencimiento[] | null>(null);
  const [error, setError] = useState("");
  const [sinModulo, setSinModulo] = useState(false);

  const cargar = useCallback(
    () =>
      fetch(`/api/finanzas/vencimientos?ambito=${espacio}`, { cache: "no-store" })
        .then(async (r) => {
          if (r.status === 403) return setSinModulo(true);
          const cuerpo = await r.json().catch(() => null);
          if (!r.ok || !cuerpo) throw new Error(cuerpo?.error || t("error"));
          setLista(cuerpo.vencimientos ?? []);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : t("error"))),
    [espacio, t],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (sinModulo) return <SinGestion />;
  if (error) return <NegocioSinLeer error={error} onReintentar={() => void cargar()} />;
  if (!lista) {
    return (
      <p className="empty-note" role="status">
        {tc("estados.cargando")}
      </p>
    );
  }

  return (
    <>
      {lista.length === 0 ? (
        <div className="eo-nada">
          <CalendarCheck size={28} />
          <b>{t("nada")}</b>
          <p>{t("nada_ayuda")}</p>
        </div>
      ) : (
        ETAPAS.map(({ clave, titulo }) => {
          const deLaEtapa = lista.filter((v) => v.etapa === clave);
          if (deLaEtapa.length === 0) return null;
          return (
            <Grupo key={clave} titulo={t(titulo)} cantidad={deLaEtapa.length}>
              {deLaEtapa.map((v) => (
                <button key={v.clave} type="button" className="eo-fila" onClick={() => irA(...dondeEsta(v, espacio))}>
                  <span className="eo-fila-texto">
                    <b>{nombrar(v)}</b>
                    <small className={v.dias === 0 ? "eo-atencion" : undefined}>{t("vence", {
                        dias: v.dias,
                        dia: `${diaDeSemana(v.vence_el, idioma, "long")} ${Number(v.vence_el.slice(8, 10))}`,
                      })}</small>
                  </span>
                  <span className="eo-fila-monto">
                    {v.monto === null
                      ? t("sin_monto")
                      : v.monto_es_piso
                        ? t("desde", { monto: f.dinero(v.monto, v.moneda) })
                        : f.dinero(v.monto, v.moneda)}
                  </span>
                </button>
              ))}
            </Grupo>
          );
        })
      )}
      <VerTodos onClick={() => irA("ajustes", "avisos")}>{t("avisos")}</VerTodos>
    </>
  );
}
