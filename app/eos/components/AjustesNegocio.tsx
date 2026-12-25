"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import Emisor from "./negocio/Emisor";
import ClavesApi from "./negocio/ClavesApi";
import MiEmpresa from "./MiEmpresa";
import { SubNav } from "./SeccionNav";
import { useEtiquetaEspacio } from "./EspacioContext";
import type { FuncionOcultable } from "./espacios";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";

/**
 * Ajustes del negocio (05/10/2026).
 *
 * Junta lo que se configura una vez y era de la empresa pero vivía repartido:
 * los datos del emisor (antes el engranaje de Facturación, dentro de Negocio)
 * y los datos de la empresa con su equipo (antes solo en el Perfil, que sigue
 * mostrándolos). Y suma lo nuevo de la v232: qué funciones usa este negocio.
 */
type Parte = "funciones" | "empresa" | "emisor" | "desarrollador";

const PARTES: Parte[] = ["funciones", "empresa", "emisor", "desarrollador"];

const FUNCIONES: FuncionOcultable[] = ["catalogo", "clientes"];

type Props = {
  empresaId: string | null;
  funcionesOcultas: FuncionOcultable[];
  puedoAdministrar: boolean;
  onFuncionesCambiadas: (ocultas: FuncionOcultable[]) => void;
};

export default function AjustesNegocio(props: Props) {
  return (
    <TextosDeSeccion archivo="empresa">
      <Ajustes {...props} />
    </TextosDeSeccion>
  );
}

function Ajustes({ empresaId, funcionesOcultas, puedoAdministrar, onFuncionesCambiadas }: Props) {
  const t = useTranslations("empresa");
  const { delServidor } = useErrores();
  const etiquetaEspacio = useEtiquetaEspacio();
  const [parte, setParte] = useState<Parte>("funciones");
  const [guardando, setGuardando] = useState<FuncionOcultable | null>(null);
  const [error, setError] = useState("");

  async function alternar(funcion: FuncionOcultable) {
    if (!empresaId || guardando) return;

    const nuevas = funcionesOcultas.includes(funcion)
      ? funcionesOcultas.filter((f) => f !== funcion)
      : [...funcionesOcultas, funcion];

    setGuardando(funcion);
    setError("");

    try {
      const r = await fetch("/api/empresa/funciones", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ empresa_id: empresaId, funciones_ocultas: nuevas }),
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(datos?.error, t("ajustes.no_guardo")));
      onFuncionesCambiadas((datos?.funciones_ocultas ?? nuevas) as FuncionOcultable[]);
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setGuardando(null);
    }
  }

  return (
    <div className="view" id="view-ajustes-negocio">
      <div className="page page-in">
        <div className="page-header">
          <div className="page-eyebrow">{etiquetaEspacio}</div>
          <div className="page-title">{t("ajustes.titulo")}</div>
          <div className="page-sub">{t("ajustes.detalle")}</div>
        </div>

        <SubNav
          subs={PARTES.map((clave) => ({
            clave,
            etiqueta: t(`ajustes.${clave}`),
            detalle: t(`ajustes.${clave}_detalle`),
          }))}
          sub={parte}
          onSub={setParte}
          ariaLabel={t("ajustes.partes")}
        />

        {parte === "funciones" && (
          <div className="card">
            <div className="card-title">{t("ajustes.de_este_negocio")}</div>
            <div className="card-sub">
              {t("ajustes.que_pasa")}
            </div>

            <div className="funciones-lista">
              {FUNCIONES.map((f) => {
                const prendida = !funcionesOcultas.includes(f);
                return (
                  <div className="funcion-fila" key={f}>
                    <div>
                      <div className="funcion-nombre">{t(`ajustes.${f}`)}</div>
                      <div className="funcion-detalle">{t(`ajustes.${f}_detalle`)}</div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prendida}
                      aria-label={t(`ajustes.${f}`)}
                      className={`interruptor${prendida ? " is-on" : ""}`}
                      disabled={!puedoAdministrar || !empresaId || guardando !== null}
                      onClick={() => void alternar(f)}
                    />
                  </div>
                );
              })}
            </div>

            {!puedoAdministrar && (
              <p className="empty-note" style={{ marginTop: 10 }}>
                {t("ajustes.solo_admin")}
              </p>
            )}
            {error && (
              <p className="neg-error" role="alert">
                {error}
              </p>
            )}
          </div>
        )}

        {parte === "empresa" && <MiEmpresa />}
        {parte === "emisor" && <Emisor />}
        {parte === "desarrollador" && <ClavesApi puedoAdministrar={puedoAdministrar} />}
      </div>
    </div>
  );
}
