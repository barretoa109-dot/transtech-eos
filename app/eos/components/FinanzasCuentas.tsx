"use client";

import { useCallback, useEffect, useState } from "react";
import { Eye, EyeOff, Landmark, Plus, X } from "lucide-react";

import { aTextoEditable, leerMontoEscrito } from "@/lib/eos/onboarding-datos";
import { formatearMonto } from "@/lib/finanzas/formato";
import { monedaConocida, redondearMonto } from "@/lib/finanzas/monedas";

type Cuenta = {
  id?: string;
  nombre: string;
  tipo: string;
  institucion: string;
  saldo_declarado: string;
  /** La de la cuenta, no la del panel. Vacía en una recién agregada. */
  moneda?: string;
  /** El saldo tal como vino y su fecha: si no se tocó, se guarda con la misma fecha. */
  original?: { saldo: string; el: string | null };
  recibe_avisos: boolean;
  /** Declarado + lo anotado después (v240/PR E). null = sin punto de partida para calcularlo. */
  segunMovimientos?: number | null;
};

type Cobertura = { total: number; con_avisos: number; ciegas: number };

const VACIA: Cuenta = {
  nombre: "",
  tipo: "banco",
  institucion: "",
  saldo_declarado: "",
  recibe_avisos: false,
};

/** Lo escrito como número, para sumar y mostrar. Lo que no se entiende se avisa al guardar. */
function montoDe(texto: string): number {
  try {
    return leerMontoEscrito(texto, "") ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Los mismos siete que acepta la ruta. Si se agrega uno allá, va acá también.
 *
 * "Sin clasificar" es el que pone el chat cuando alguien dice "tengo 3
 * millones en Ueno" sin decir qué clase de institución es. Aparece en la
 * lista a propósito, aunque nadie lo elija a mano: si no estuviera, el
 * desplegable mostraría "Banco" sobre una cuenta que no lo es, y el primer
 * guardado de esta pantalla convertiría la suposición en un dato.
 */
const TIPOS: { valor: string; etiqueta: string }[] = [
  { valor: "banco", etiqueta: "Banco" },
  { valor: "cooperativa", etiqueta: "Cooperativa" },
  { valor: "financiera", etiqueta: "Financiera" },
  { valor: "billetera", etiqueta: "Billetera" },
  { valor: "efectivo", etiqueta: "Efectivo" },
  { valor: "tarjeta_credito", etiqueta: "Tarjeta de crédito" },
  { valor: "otro", etiqueta: "Sin clasificar" },
];

/**
 * Dónde vive la plata, y cuánto hay en total.
 *
 * ============================================================
 * ESTABA CONSTRUIDO Y NO SE VEÍA DESDE NINGUNA PANTALLA
 * ============================================================
 *
 * `eos_finanzas_cuentas` y su ruta existen desde hace semanas, con los seis
 * tipos que tiene una PYME paraguaya de verdad —banco, cooperativa,
 * financiera, billetera, efectivo, tarjeta—. Lo único que escribía ahí era el
 * onboarding: se preguntaba una vez, se guardaba, y después no había dónde
 * verlo ni corregirlo.
 *
 * ============================================================
 * EL TOTAL ES EL NÚMERO QUE TODA APP DE FINANZAS MUESTRA
 * ============================================================
 *
 * Y es el que faltaba. El panel contesta "¿estoy bien?" —disponible real,
 * compromisos, colchón— pero nunca decía cuánto tiene la persona en total.
 * Son dos preguntas distintas: una es sobre el mes, la otra sobre la
 * situación.
 *
 * ============================================================
 * PERO NO SE LLAMA PATRIMONIO NETO, PORQUE NO LO ES
 * ============================================================
 *
 * Lo que se suma acá son SALDOS DECLARADOS: lo que la persona escribió el día
 * que lo escribió. No es una lectura de banco ni un patrimonio auditado, y
 * ponerle ese nombre lo haría sonar como un dato del sistema en vez de un dato
 * suyo.
 *
 * Por eso el título dice "declarado" y, cuando la fecha es vieja, la tarjeta
 * lo dice. Un total que envejece en silencio es peor que no tenerlo: se lee
 * como actual y se decide sobre él.
 *
 * ============================================================
 * LA COLUMNA QUE MÁS IMPORTA ES LA DE LOS OJOS
 * ============================================================
 *
 * `recibe_avisos` dice de qué cuentas EOS ve movimientos llegar. Sin eso, un
 * disponible real calculado sobre una sola cuenta parece el total de la
 * persona. La tarjeta lo declara: cuántas ve y cuántas no.
 */
export default function FinanzasCuentas({ moneda }: { moneda: string }) {
  const [cuentas, setCuentas] = useState<Cuenta[] | null>(null);
  const [cobertura, setCobertura] = useState<Cobertura | null>(null);
  const [desdeCuando, setDesdeCuando] = useState<string | null>(null);
  /** El saldo de hoy, cuando EOS lo calcula desde estas mismas cuentas (sin Constitución). */
  const [estimadoHoy, setEstimadoHoy] = useState<{ monto: number; moneda: string } | null>(null);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    // Lo declarado es una foto del día que se cargó. Si EOS parte de estas
    // cuentas para calcular, el saldo de hoy ya descuenta lo anotado desde
    // entonces: sin esta línea, la persona anotaba gastos y el número de acá
    // no se movía nunca.
    fetch("/api/finanzas/estado", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((e: { configurado?: boolean; desde_cuentas?: boolean; saldo_estimado?: number; moneda?: string } | null) =>
        setEstimadoHoy(
          e?.configurado && e.desde_cuentas && typeof e.saldo_estimado === "number"
            ? { monto: e.saldo_estimado, moneda: e.moneda ?? moneda }
            : null,
        ),
      )
      .catch(() => setEstimadoHoy(null));

    return fetch("/api/finanzas/cuentas", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((payload) => {
        const lista: Cuenta[] = (payload.cuentas ?? []).map(
          (c: {
            id?: string;
            nombre: string;
            tipo: string;
            institucion: string | null;
            moneda: string | null;
            saldo_declarado: number | null;
            saldo_declarado_el: string | null;
            recibe_avisos: boolean;
            segun_movimientos?: number | null;
          }) => ({
            id: c.id,
            nombre: c.nombre,
            tipo: c.tipo,
            institucion: c.institucion ?? "",
            saldo_declarado: aTextoEditable(c.saldo_declarado),
            moneda: monedaConocida(c.moneda),
            original: { saldo: aTextoEditable(c.saldo_declarado), el: c.saldo_declarado_el },
            recibe_avisos: Boolean(c.recibe_avisos),
            segunMovimientos: c.segun_movimientos ?? null,
          }),
        );

        // La más vieja manda: el total vale lo que vale el saldo más
        // desactualizado que lo compone.
        const fechas = (payload.cuentas ?? [])
          .filter((c: { moneda: string | null }) => monedaConocida(c.moneda) === monedaConocida(moneda))
          .map((c: { saldo_declarado_el: string | null }) => c.saldo_declarado_el)
          .filter((f: string | null): f is string => Boolean(f))
          .sort();

        setCuentas(lista);
        setCobertura(payload.cobertura ?? null);
        setDesdeCuando(fechas[0] ?? null);
      })
      .catch(() => setCuentas([]));
  }, [moneda]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (cuentas === null) return null;

  async function guardar() {
    setGuardando(true);
    setError("");

    try {
      const res = await fetch("/api/finanzas/cuentas", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cuentas: (cuentas ?? []).map((c) => ({
            id: c.id,
            nombre: c.nombre,
            tipo: c.tipo,
            institucion: c.institucion,
            moneda: c.moneda ?? moneda,
            saldo_declarado: leerMontoEscrito(c.saldo_declarado, c.nombre || "esa cuenta"),
            saldo_declarado_el: c.saldo_declarado === c.original?.saldo ? c.original.el : undefined,
            recibe_avisos: c.recibe_avisos,
          })),
        }),
      });

      if (!res.ok) throw new Error("fallo");

      setEditando(false);
      await cargar();
    } catch (e) {
      setError(e instanceof Error && e.message !== "fallo" ? e.message : "No pudimos guardarlo. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  const actualizar = (i: number, campo: keyof Cuenta, valor: string | boolean) =>
    setCuentas((prev) => (prev ?? []).map((c, j) => (j === i ? { ...c, [campo]: valor } : c)));

  // El total es de una sola moneda: dólares y guaraníes nunca se suman.
  const conSaldo = cuentas.filter(
    (c) => c.saldo_declarado.trim() !== "" && monedaConocida(c.moneda, moneda) === monedaConocida(moneda),
  );
  const total = conSaldo.reduce((suma, c) => suma + (montoDe(c.saldo_declarado)), 0);

  /* ---------- vista compacta ---------- */
  if (!editando) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">
            <Landmark size={14} />
            DÓNDE ESTÁ TU PLATA
          </span>
        </div>

        {cuentas.length === 0 ? (
          <p className="prose" style={{ marginTop: 10 }}>
            Banco, cooperativa, billetera, el efectivo del cajón. Decile a EOS dónde tenés plata y
            cuánto hay, y vas a ver el total en un solo lugar. Podés poner solo los nombres si no
            querés cargar montos.
          </p>
        ) : (
          <>
            {conSaldo.length > 0 && (
              <div style={{ marginTop: 6, marginBottom: 12 }}>
                <div className="fin-row-label" style={{ opacity: 0.75 }}>
                  Total declarado
                </div>
                <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em" }}>
                  {formatearMonto(total, moneda)}
                </div>
                {desdeCuando && (
                  <div className="prose" style={{ fontSize: 12, opacity: 0.6, marginTop: 2 }}>
                    Según lo que cargaste, lo más viejo del {desdeCuando}. No es una lectura del
                    banco.
                  </div>
                )}
                {estimadoHoy && (
                  <div className="fin-estimado-hoy">
                    Hoy, restando lo que anotaste: <strong>{formatearMonto(estimadoHoy.monto, estimadoHoy.moneda)}</strong>
                  </div>
                )}
              </div>
            )}

            <div className="fin-rows">
              {cuentas.map((c, i) => {
                /*
                 * "Según tus movimientos" sólo se muestra cuando hay algo que
                 * decir: sin movimientos desde que se declaró el saldo, los
                 * dos números coinciden y repetirlo es ruido, no información.
                 */
                const difiere =
                  c.segunMovimientos != null &&
                  redondearMonto(c.segunMovimientos, c.moneda ?? moneda) !==
                    redondearMonto(montoDe(c.saldo_declarado), c.moneda ?? moneda);

                return (
                  <div className="fin-row" key={`${c.nombre}-${i}`}>
                    <span className="fin-row-label">
                      {c.recibe_avisos ? (
                        <Eye size={12} style={{ display: "inline", marginRight: 5, verticalAlign: -1 }} />
                      ) : (
                        <EyeOff
                          size={12}
                          style={{ display: "inline", marginRight: 5, verticalAlign: -1, opacity: 0.45 }}
                        />
                      )}
                      {c.nombre}
                      {c.institucion ? ` · ${c.institucion}` : ""}
                    </span>
                    <span className="fin-row-value" style={{ textAlign: "right" }}>
                      <div>
                        {c.saldo_declarado.trim() === ""
                          ? "—"
                          : formatearMonto(montoDe(c.saldo_declarado), c.moneda ?? moneda)}
                      </div>
                      {difiere && (
                        <div style={{ fontSize: 11, opacity: 0.65, fontWeight: 400 }}>
                          según tus movimientos: {formatearMonto(c.segunMovimientos as number, c.moneda ?? moneda)}
                        </div>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>

            {/*
              La honestidad de todo el panel depende de esta línea. Si EOS solo
              ve una de cuatro cuentas, el disponible real que muestra arriba no
              es el disponible de la persona, y quien lo lee tiene derecho a
              saberlo sin ir a buscarlo.
            */}
            {cobertura && cobertura.ciegas > 0 && (
              <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.75 }}>
                EOS ve movimientos de {cobertura.con_avisos} de tus {cobertura.total} cuentas. De
                {cobertura.ciegas === 1 ? " la otra" : ` las otras ${cobertura.ciegas}`} solo sabe
                lo que le cuentes.
              </p>
            )}
          </>
        )}

        <button
          type="button"
          className="chip"
          style={{ marginTop: 12, cursor: "pointer" }}
          onClick={() => {
            setEditando(true);
            if (cuentas.length === 0) setCuentas([{ ...VACIA }]);
          }}
        >
          {cuentas.length === 0 ? "Decirle a EOS" : "Editar"}
        </button>
      </div>
    );
  }

  /* ---------- editor ---------- */
  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <Landmark size={14} />
          DÓNDE ESTÁ TU PLATA
        </span>
      </div>

      <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.8 }}>
        El saldo es opcional: sin él la cuenta igual sirve para saber qué ve EOS y qué no. Marcá el
        ojo en las cuentas cuyos avisos te llegan por correo — son las que EOS puede seguir solo.
      </p>

      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        {cuentas.map((c, i) => (
          <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <select
              value={c.tipo}
              onChange={(e) => actualizar(i, "tipo", e.target.value)}
              style={campo(120)}
              aria-label="Tipo de cuenta"
            >
              {TIPOS.map((t) => (
                <option key={t.valor} value={t.valor}>
                  {t.etiqueta}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={c.nombre}
              onChange={(e) => actualizar(i, "nombre", e.target.value)}
              placeholder="Cuenta sueldo"
              style={{ ...campo(0), flex: 2, minWidth: 110 }}
              aria-label="Nombre de la cuenta"
            />
            <input
              type="text"
              value={c.institucion}
              onChange={(e) => actualizar(i, "institucion", e.target.value)}
              placeholder="Institución"
              style={{ ...campo(0), flex: 1, minWidth: 100 }}
              aria-label="Institución"
            />
            <input
              type="text"
              inputMode="numeric"
              value={c.saldo_declarado}
              onChange={(e) => actualizar(i, "saldo_declarado", e.target.value)}
              placeholder="saldo"
              style={{ ...campo(0), flex: 1, minWidth: 90 }}
              aria-label="Saldo declarado"
            />
            <button
              type="button"
              onClick={() => actualizar(i, "recibe_avisos", !c.recibe_avisos)}
              aria-label={c.recibe_avisos ? "EOS ve esta cuenta" : "EOS no ve esta cuenta"}
              aria-pressed={c.recibe_avisos}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                opacity: c.recibe_avisos ? 1 : 0.35,
              }}
            >
              {c.recibe_avisos ? <Eye size={16} /> : <EyeOff size={16} />}
            </button>
            <button
              type="button"
              onClick={() => setCuentas((prev) => (prev ?? []).filter((_, j) => j !== i))}
              aria-label="Quitar"
              style={{ background: "none", border: "none", cursor: "pointer", opacity: 0.5 }}
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>

      <button
        type="button"
        className="chip"
        style={{ marginTop: 10, cursor: "pointer" }}
        onClick={() => setCuentas((prev) => [...(prev ?? []), { ...VACIA }])}
      >
        <Plus size={12} /> Agregar
      </button>

      {error && (
        <p className="prose" style={{ marginTop: 10, color: "var(--amber)" }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button
          type="button"
          className="reco-btn"
          onClick={() => {
            setEditando(false);
            void cargar();
          }}
          disabled={guardando}
        >
          Cancelar
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => void guardar()}
          disabled={guardando}
          style={{ cursor: guardando ? "wait" : "pointer" }}
        >
          {guardando ? "Guardando…" : "Guardar"}
        </button>
      </div>
    </div>
  );
}

function campo(ancho: number) {
  return {
    padding: "9px 10px",
    borderRadius: 8,
    border: "1px solid var(--border, #e2e8f0)",
    fontSize: 16,
    ...(ancho ? { width: ancho } : {}),
  } as const;
}
