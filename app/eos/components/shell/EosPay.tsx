"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";

import { codigoValido } from "@/lib/eos-pay/invitacion";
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

const QUE_VA_A_HACER = ["Pagar lo que vence sin salir de EOS", "Que el pago quede anotado solo"];

const cuantas = (n: number) => `${n.toLocaleString("es-PY")} ${n === 1 ? "persona" : "personas"}`;

/**
 * EOS Pay todavía no existe: lo que funciona es la lista de espera.
 *
 * El contador es el real. Si no se pudo leer no se muestra un cero: se explica
 * qué va a ser y se ofrece probar de nuevo.
 */
export default function EosPay() {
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
          if (!r.ok || !datos) throw new Error(datos?.error || "No pudimos abrir la lista de espera.");
          setLista(datos);
          setError("");
          return true;
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : "No pudimos abrir la lista de espera.");
          return false;
        }),
    [],
  );

  useEffect(() => {
    void pedir("GET");
  }, [pedir]);

  async function anotarme() {
    const escrito = codigo.trim();
    if (conCodigo && escrito && !codigoValido(escrito)) {
      setError("Ese código no es válido. Tiene 8 letras y números.");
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
      avisar("No pudimos copiarlo. Mantené apretado el código para copiarlo.");
    }
  }

  async function compartir(enlace: string) {
    if (typeof navigator.share !== "function") return copiar(enlace, "Enlace copiado");
    try {
      await navigator.share({ title: "EOS Pay", text: "Sumate conmigo a la lista de espera de EOS Pay.", url: enlace });
    } catch {
      // Cerró la hoja de compartir: no hay nada que avisar.
    }
  }

  const aviso = error ? (
    <p className="eo-nota eo-error" role="alert">
      {error}{" "}
      {lista ? null : (
        <button type="button" className="eo-ver" onClick={() => void pedir("GET")}>
          Probar de nuevo
        </button>
      )}
    </p>
  ) : null;

  if (lista?.anotado && lista.posicion !== null) {
    return (
      <>
        <div className="eo-dato">
          <h2>Tu puesto en la lista</h2>
          <span className="eo-numero">{lista.posicion.toLocaleString("es-PY")}</span>
          <p>De {cuantas(lista.total)}</p>
        </div>

        {aviso}

        {lista.enlace && lista.codigo ? (
          <div className="eo-invitar">
            <p>
              Subís {lista.puestos_por_invitado} puestos por cada persona que se anote con tu enlace.
              {lista.invitados > 0 ? ` Ya se ${lista.invitados === 1 ? "anotó" : "anotaron"} ${cuantas(lista.invitados)}.` : ""}
            </p>
            <button type="button" className="eo-boton" onClick={() => void compartir(lista.enlace as string)}>
              <Share2 size={20} /> Compartir mi enlace
            </button>
            <div className="eo-fila">
              <span className="eo-fila-texto">
                <small>Tu código</small>
                <b className="eo-codigo">{lista.codigo}</b>
              </span>
              <button
                type="button"
                className="eo-redondo"
                aria-label="Copiar mi código"
                onClick={() => void copiar(lista.codigo as string, "Código copiado")}
              >
                <Copy size={20} />
              </button>
            </div>
          </div>
        ) : null}

        <p className="eo-nota">EOS Pay todavía no se puede usar. Hoy EOS no guarda ni mueve tu plata.</p>
        {porSalir ? (
          <div className="eo-par-botones">
            <button type="button" className="eo-boton segundo" disabled={ocupada} onClick={() => void salir()}>
              Salir y perder mi puesto
            </button>
            <button type="button" className="eo-boton segundo" onClick={() => setPorSalir(false)}>
              Quedarme
            </button>
          </div>
        ) : (
          <button type="button" className="eo-ver eo-salir" onClick={() => setPorSalir(true)}>
            Salir de la lista
          </button>
        )}
      </>
    );
  }

  return (
    <>
      {lista && lista.total > 0 ? (
        <div className="eo-dato">
          <h2>En la lista de espera</h2>
          <span className="eo-numero">{lista.total.toLocaleString("es-PY")}</span>
          <p>{lista.total === 1 ? "persona anotada" : "personas anotadas"}</p>
        </div>
      ) : null}

      <div className="eo-pronto-caja">
        <p>Hoy EOS te avisa qué vence. Con EOS Pay lo vas a pagar desde acá.</p>
        <ul>
          {QUE_VA_A_HACER.map((t) => (
            <li key={t}>
              <Check size={20} /> {t}
            </li>
          ))}
        </ul>
        <small>Todavía no se puede usar. EOS no guarda ni mueve tu plata.</small>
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
              placeholder="Código de quien te invitó"
              aria-label="Código de quien te invitó"
              onChange={(e) => setCodigo(e.target.value.toUpperCase())}
            />
          ) : null}
          <button type="button" className="eo-boton" disabled={ocupada} onClick={() => void anotarme()}>
            {ocupada ? "Un momento…" : "Sumarme a la lista"}
          </button>
          {conCodigo ? null : (
            <button type="button" className="eo-ver" onClick={() => setConCodigo(true)}>
              Tengo un código de invitación
            </button>
          )}
          <p className="eo-nota">Es gratis y no te pedimos tarjeta ni datos del banco.</p>
        </div>
      ) : null}
    </>
  );
}
