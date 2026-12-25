"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { useTranslations } from "use-intl";

import { codigoValido } from "@/lib/eos-pay/invitacion";
import { useFormato } from "../regional/ProveedorRegional";
import { useShell } from "./ShellContext";

type Lista = {
  total: number;
  anotado: boolean;
  posicion: number | null;
  codigo: string | null;
  invitados: number;
  puestos_por_invitado: number;
  enlace: string | null;
};

const QUE_VA_A_HACER = ["pagar", "anotado_solo"] as const;

/**
 * EOS Pay todavía no existe: lo que funciona es la lista de espera.
 *
 * El contador es el real. Si no se pudo leer no se muestra un cero: se explica
 * qué va a ser y se ofrece probar de nuevo.
 */
export default function EosPay() {
  const t = useTranslations("marco.pay");
  const tc = useTranslations("common");
  const { numero } = useFormato();
  const { avisar } = useShell();
  const [lista, setLista] = useState<Lista | null>(null);
  const [error, setError] = useState("");
  const [ocupada, setOcupada] = useState(false);
  const [conCodigo, setConCodigo] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [porSalir, setPorSalir] = useState(false);

  const pedir = useCallback(
    (metodo: "GET" | "POST" | "DELETE", cuerpo?: { codigo: string }) =>
      fetch("/api/eos-pay/lista", {
        method: metodo,
        cache: "no-store",
        ...(cuerpo ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : {}),
      })
        .then(async (r) => {
          const datos = await r.json().catch(() => null);
          if (!r.ok || !datos) throw new Error(datos?.error || t("error"));
          setLista(datos);
          setError("");
          return true;
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : t("error"));
          return false;
        }),
    [t],
  );

  useEffect(() => {
    void pedir("GET");
  }, [pedir]);

  async function anotarme() {
    const escrito = codigo.trim();
    if (conCodigo && escrito && !codigoValido(escrito)) {
      setError(t("codigo_malo"));
      return;
    }
    setOcupada(true);
    await pedir("POST", conCodigo && escrito ? { codigo: escrito } : undefined);
    setOcupada(false);
  }

  async function salir() {
    setOcupada(true);
    if (await pedir("DELETE")) setPorSalir(false);
    setOcupada(false);
  }

  async function copiar(texto: string, listo: string) {
    try {
      await navigator.clipboard.writeText(texto);
      avisar(listo);
    } catch {
      avisar(t("error_copiar"));
    }
  }

  async function compartir(enlace: string) {
    if (typeof navigator.share !== "function") return copiar(enlace, t("enlace_copiado"));
    try {
      await navigator.share({ title: "EOS Pay", text: t("invitacion"), url: enlace });
    } catch {
      // Cerró la hoja de compartir: no hay nada que avisar.
    }
  }

  const aviso = error ? (
    <p className="eo-nota eo-error" role="alert">
      {error}{" "}
      {lista ? null : (
        <button type="button" className="eo-ver" onClick={() => void pedir("GET")}>
          {tc("acciones.reintentar")}
        </button>
      )}
    </p>
  ) : null;

  if (lista?.anotado && lista.posicion !== null) {
    return (
      <>
        <div className="eo-dato">
          <h2>{t("tu_puesto")}</h2>
          <span className="eo-numero">{numero(lista.posicion)}</span>
          <p>{t("de_total", { n: lista.total, total: numero(lista.total) })}</p>
        </div>

        {aviso}

        {lista.enlace && lista.codigo ? (
          <div className="eo-invitar">
            <p>
              {t("subis", { puestos: lista.puestos_por_invitado })}
              {lista.invitados > 0 ? ` ${t("sumaste", { n: lista.invitados, total: numero(lista.invitados) })}` : ""}
            </p>
            <button type="button" className="eo-boton" onClick={() => void compartir(lista.enlace as string)}>
              <Share2 size={20} /> {t("compartir")}
            </button>
            <div className="eo-fila">
              <span className="eo-fila-texto">
                <small>{t("tu_codigo")}</small>
                <b className="eo-codigo">{lista.codigo}</b>
              </span>
              <button
                type="button"
                className="eo-redondo"
                aria-label={t("copiar_codigo")}
                onClick={() => void copiar(lista.codigo as string, t("codigo_copiado"))}
              >
                <Copy size={20} />
              </button>
            </div>
          </div>
        ) : null}

        <p className="eo-nota">{t("nota")}</p>
        {porSalir ? (
          <div className="eo-par-botones">
            <button type="button" className="eo-boton segundo" disabled={ocupada} onClick={() => void salir()}>
              {t("salir_y_perder")}
            </button>
            <button type="button" className="eo-boton segundo" onClick={() => setPorSalir(false)}>
              {t("quedarme")}
            </button>
          </div>
        ) : (
          <button type="button" className="eo-ver eo-salir" onClick={() => setPorSalir(true)}>
            {t("salir")}
          </button>
        )}
      </>
    );
  }

  return (
    <>
      {lista && lista.total > 0 ? (
        <div className="eo-dato">
          <h2>{t("en_lista")}</h2>
          <span className="eo-numero">{numero(lista.total)}</span>
          <p>{t("anotadas", { n: lista.total })}</p>
        </div>
      ) : null}

      <div className="eo-pronto-caja">
        <p>{t("que_es")}</p>
        <ul>
          {QUE_VA_A_HACER.map((clave) => (
            <li key={clave}>
              <Check size={20} /> {t(clave)}
            </li>
          ))}
        </ul>
        <small>{t("todavia_no")}</small>
      </div>

      {aviso}

      {lista ? (
        <div className="eo-invitar">
          {conCodigo ? (
            <input
              value={codigo}
              maxLength={8}
              autoFocus
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              placeholder={t("codigo_ajeno")}
              aria-label={t("codigo_ajeno")}
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
            />
          ) : null}
          <button type="button" className="eo-boton" disabled={ocupada} onClick={() => void anotarme()}>
            {ocupada ? tc("estados.un_momento") : t("sumarme")}
          </button>
          {conCodigo ? null : (
            <button type="button" className="eo-ver" onClick={() => setConCodigo(true)}>
              {t("tengo_codigo")}
            </button>
          )}
          <p className="eo-nota">{t("gratis")}</p>
        </div>
      ) : null}
    </>
  );
}
