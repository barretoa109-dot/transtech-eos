"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Columns2,
  Landmark,
  Loader2,
  PiggyBank,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
} from "lucide-react";

import FinanzasBuzon from "./FinanzasBuzon";
import { createClient } from "@/lib/supabase/client";
import { RUBROS } from "@/lib/eos/rubros";
import {
  aTextoEditable,
  cuentasParaGuardar,
  fijosParaGuardar,
  leerMontoEscrito,
  type CuentaEscrita as Cuenta,
  type FijoEscrito as Fijo,
} from "@/lib/eos/onboarding-datos";
import { formatearMonto } from "@/lib/finanzas/formato";

/**
 * La conversación fundacional.
 *
 * La hoja de ruta la define por su cierre, no por sus preguntas: "una sola
 * conversación que termina en «ya no tenés que contarme nada más»".
 *
 * Por eso esto NO es un formulario aunque guarde datos. Las diferencias son
 * deliberadas y hay que sostenerlas si alguien la modifica:
 *
 *   * Una cosa por pantalla. Nunca una grilla de campos: quien evita mirar sus
 *     finanzas por ansiedad cierra la pestaña ante un tablero de veinte casillas.
 *   * EOS habla en primera persona y explica POR QUÉ pregunta cada cosa. Un
 *     formulario pide datos; una conversación da un motivo.
 *   * Nada de culpa. La pantalla de deudas dice "no es para juzgarte" porque el
 *     usuario que este producto busca llega avergonzado, no desinformado.
 *   * Se puede abandonar. Cada paso se guarda, así que volver no es empezar de
 *     nuevo — y eso es lo que permite que sea "una sola" conversación aunque
 *     ocurra en tres ratos distintos.
 */

type Paso =
  | "bienvenida"
  | "rubro"
  | "cuentas"
  | "ingresos"
  | "gastos_fijos"
  | "deudas"
  | "preocupaciones"
  | "correo"
  | "cierre";

/*
 * El cuestionario de plata personal, en orden. `rubro` NO está acá a
 * propósito: es la rama del negocio, no un paso del cuestionario — no suma al
 * "N de 8" ni avanza con `avanzar()`, y por eso tampoco se guarda en el
 * servidor (recargar en esa pantalla devuelve a la elección, que es correcto).
 */
const ORDEN: Paso[] = [
  "bienvenida",
  "cuentas",
  "gastos_fijos",
  "ingresos",
  "deudas",
  "preocupaciones",
  "correo",
  "cierre",
];

/*
 * El camino corto: cuánto tenés, qué tenés que pagar, y tu Saldo Libre Real.
 *
 * Desde el 23/12/2026 pide el saldo: sin él el panel responde "sin configurar"
 * y la persona terminaba los pasos sin ver su número. Los ingresos pasaron a
 * "sumar más", porque el cálculo no los suma hasta que entran.
 *
 * Antes eran ocho pasos —hasta deudas y "qué te preocupa"— y la pantalla final
 * contaba renglones ("Cuentas: 2"). Quien llega con plata ajustada no
 * necesita declarar sus deudas para empezar a ver su mes: necesita ver, en dos
 * minutos, cuánto le queda. Deudas, preocupaciones y avisos del banco siguen
 * existiendo, pero son un "sumar más" opcional desde el cierre.
 */
const CORTO: Paso[] = ["bienvenida", "cuentas", "gastos_fijos", "cierre"];
const EXTRAS: Paso[] = ["ingresos", "deudas", "preocupaciones", "correo"];

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;

const TIPOS_CUENTA = [
  { valor: "banco", etiqueta: "Banco" },
  { valor: "cooperativa", etiqueta: "Cooperativa" },
  { valor: "financiera", etiqueta: "Financiera" },
  { valor: "billetera", etiqueta: "Billetera" },
  { valor: "efectivo", etiqueta: "Efectivo" },
  { valor: "tarjeta_credito", etiqueta: "Tarjeta" },
];

const TIPOS_DEUDA = [
  { valor: "prestamo", etiqueta: "Préstamo" },
  { valor: "tarjeta", etiqueta: "Tarjeta" },
  { valor: "proveedor", etiqueta: "Proveedor" },
  { valor: "familiar", etiqueta: "Familiar" },
  { valor: "impuesto", etiqueta: "Impuesto" },
  { valor: "otro", etiqueta: "Otro" },
];

/** Lo que hace falta del panel para mostrar el número al cerrar. */
type SaldoLibre = { moneda: string; tenes: number; libre: number };
type Deuda = {
  id?: string;
  acreedor: string;
  tipo: string;
  saldo_declarado: string;
  cuota_monto: string;
  cuota_dia: string;
  preocupa: boolean;
};

const CUENTA_VACIA: Cuenta = { nombre: "", tipo: "banco", recibe_avisos: false, saldo: "" };
const DEUDA_VACIA: Deuda = {
  acreedor: "",
  tipo: "prestamo",
  saldo_declarado: "",
  cuota_monto: "",
  cuota_dia: "",
  preocupa: false,
};

export default function OnboardingConversacion({ onListo }: { onListo?: (vista?: string) => void }) {
  const [paso, setPaso] = useState<Paso>("bienvenida");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [rubroElegido, setRubroElegido] = useState<string | null>(null);
  /** "Las dos cosas": después del rubro sigue el cuestionario, no el chat. */
  const [tambienPersonal, setTambienPersonal] = useState(false);
  /** Quien eligió "sumar más" en el cierre recorre también deudas, preocupaciones y correo. */
  const [sumarMas, setSumarMas] = useState(false);

  const [cuentas, setCuentas] = useState<Cuenta[]>([{ ...CUENTA_VACIA }]);
  /** Lo último que quedó guardado: sin cambios no se vuelve a escribir. */
  const cuentasGuardadasRef = useRef("[]");
  /** `undefined` mientras se calcula; `null` si no hay saldo con qué calcular. */
  const [saldoLibre, setSaldoLibre] = useState<SaldoLibre | null | undefined>(undefined);
  const [fijos, setFijos] = useState<Fijo[]>([]);
  const [deudas, setDeudas] = useState<Deuda[]>([{ ...DEUDA_VACIA }]);
  const [preocupacion, setPreocupacion] = useState("");
  const [evitaMirar, setEvitaMirar] = useState("");

  // Se retoma donde quedó. Es lo que permite que abandonar a la mitad no sea
  // perder todo, y por lo tanto que la conversación pueda ser "una sola".
  useEffect(() => {
    let activo = true;

    Promise.all([
      fetch("/api/onboarding", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/finanzas/cuentas", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/finanzas/fijos", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      fetch("/api/finanzas/deudas", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
    ])
      .then(([onb, cts, fjs, dds]) => {
        if (!activo) return;

        const guardado = onb?.onboarding?.paso as Paso | "completado" | undefined;
        if (guardado && guardado !== "completado" && ORDEN.includes(guardado as Paso)) {
          setPaso(guardado as Paso);
          if (EXTRAS.includes(guardado as Paso)) setSumarMas(true);
        }
        setPreocupacion(onb?.onboarding?.preocupacion_principal ?? "");
        setEvitaMirar(onb?.onboarding?.evita_mirar ?? "");

        const cuentasGuardadas: Cuenta[] = (cts?.cuentas ?? []).map(
          (c: {
            nombre: string;
            tipo: string;
            recibe_avisos: boolean;
            saldo_declarado: number | null;
            institucion: string | null;
            moneda: string;
          }) => ({
            nombre: c.nombre,
            tipo: c.tipo,
            recibe_avisos: c.recibe_avisos,
            saldo: aTextoEditable(c.saldo_declarado),
            institucion: c.institucion,
            moneda: c.moneda,
          }),
        );
        if (cuentasGuardadas.length > 0) {
          setCuentas(cuentasGuardadas);
          cuentasGuardadasRef.current = JSON.stringify(cuentasParaGuardar(cuentasGuardadas));
        }

        const fijosGuardados: Fijo[] = (fjs?.fijos ?? []).map(
          (f: { id: string; tipo: "ingreso" | "gasto"; descripcion: string; monto: number; dia_del_mes: number }) => ({
            // Con el id, el fijo se actualiza y no pierde el registro de lo ya pagado.
            id: f.id,
            tipo: f.tipo,
            descripcion: f.descripcion,
            monto: aTextoEditable(f.monto),
            dia_del_mes: String(f.dia_del_mes),
          }),
        );
        setFijos(fijosGuardados);

        const deudasGuardadas: Deuda[] = (dds?.deudas ?? []).map(
          (d: {
            id: string;
            acreedor: string;
            tipo: string;
            saldo_declarado: number;
            cuota_monto: number | null;
            cuota_dia: number | null;
            preocupa: boolean;
          }) => ({
            id: d.id,
            acreedor: d.acreedor,
            tipo: d.tipo,
            saldo_declarado: aTextoEditable(d.saldo_declarado),
            cuota_monto: aTextoEditable(d.cuota_monto),
            cuota_dia: d.cuota_dia === null ? "" : String(d.cuota_dia),
            preocupa: d.preocupa,
          }),
        );
        if (deudasGuardadas.length > 0) setDeudas(deudasGuardadas);
      })
      .catch(() => {})
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => {
      activo = false;
    };
  }, []);

  /**
   * Guarda el avance. Si falla, FALLA a la vista.
   *
   * La primera versión ignoraba el resultado, y con la sesión vencida el
   * usuario podía recorrer la conversación entera creyendo que quedaba
   * guardada. La pantalla promete "cada respuesta queda guardada": una promesa
   * que el código no cumple es peor que no hacerla.
   */
  const marcarPaso = useCallback(
    async (siguiente: Paso | "completado", extra?: Record<string, unknown>) => {
      const res = await fetch("/api/onboarding", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paso: siguiente, ...extra }),
      });

      if (!res.ok) {
        throw new Error(
          res.status === 401
            ? "Se cerró tu sesión. Iniciá sesión de nuevo y seguimos donde quedaste."
            : "No pudimos guardar tu avance.",
        );
      }
    },
    [],
  );

  async function guardarCuentas() {
    const utiles = cuentasParaGuardar(cuentas);
    // Guardar reemplaza la lista y le pone fecha de hoy al saldo: si no cambió
    // nada, no se toca, para no separar los movimientos de su cuenta.
    const firma = JSON.stringify(utiles);
    if (firma === cuentasGuardadasRef.current) return;
    const res = await fetch("/api/finanzas/cuentas", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cuentas: utiles }),
    });
    if (!res.ok) throw new Error("No pudimos guardar tus cuentas.");
    cuentasGuardadasRef.current = firma;
  }

  async function guardarFijos() {
    const res = await fetch("/api/finanzas/fijos", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fijos: fijosParaGuardar(fijos) }),
    });
    if (!res.ok) throw new Error("No pudimos guardar tus ingresos y gastos fijos.");
  }

  /**
   * Las deudas se guardan una por una y en cuanto se completan, no al final.
   * Es el dato más caro de volver a tipear y el que más cuesta emocionalmente
   * declarar: perderlo por un cierre de pestaña sería imperdonable.
   */
  async function guardarDeudas() {
    const nuevas = deudas.filter((d) => !d.id && d.acreedor.trim().length >= 2);

    for (const d of nuevas) {
      const res = await fetch("/api/finanzas/deudas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          acreedor: d.acreedor,
          tipo: d.tipo,
          saldo_declarado: leerMontoEscrito(d.saldo_declarado, d.acreedor) ?? 0,
          cuota_monto: leerMontoEscrito(d.cuota_monto, `la cuota de ${d.acreedor}`),
          cuota_dia: d.cuota_dia === "" ? null : Number(d.cuota_dia),
          preocupa: d.preocupa,
        }),
      });

      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error ?? "No pudimos guardar una de tus deudas.");
      }
    }
  }

  /*
   * El número del cierre lo calcula el panel, no esta pantalla: si las cuentas
   * se hicieran acá, un día el onboarding y el Inicio mostrarían dos cifras.
   */
  useEffect(() => {
    if (paso !== "cierre") return;
    let vigente = true;
    fetch("/api/finanzas/estado", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((e) => {
        if (!vigente) return;
        setSaldoLibre(
          e?.configurado && !e.sin_datos
            ? { moneda: e.moneda, tenes: Number(e.saldo_estimado), libre: Number(e.disponible_real) }
            : null,
        );
      })
      .catch(() => {
        if (vigente) setSaldoLibre(null);
      });
    return () => {
      vigente = false;
      // Al volver al cierre se calcula de nuevo: no se muestra un número viejo.
      setSaldoLibre(undefined);
    };
  }, [paso]);

  const secuencia = sumarMas ? ORDEN : CORTO;

  /** Desde el cierre: seguir con ingresos, deudas, preocupaciones y avisos del banco. */
  async function sumarMasDatos() {
    setError("");
    setGuardando(true);
    try {
      await marcarPaso("ingresos");
      setSumarMas(true);
      setPaso("ingresos");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Algo no se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  async function avanzar() {
    setError("");
    setGuardando(true);

    try {
      const indice = secuencia.indexOf(paso);
      const siguiente = secuencia[indice + 1];

      if (paso === "cuentas") await guardarCuentas();
      if (paso === "gastos_fijos" || paso === "ingresos") await guardarFijos();
      if (paso === "deudas") await guardarDeudas();

      if (paso === "cierre") {
        await marcarPaso("completado");
        // Cae en su panel personal, con su mes a la vista; no en un chat vacío.
        onListo?.(tambienPersonal || !rubroElegido ? "p-inicio" : undefined);
        return;
      }

      await marcarPaso(
        siguiente,
        paso === "preocupaciones"
          ? { preocupacion_principal: preocupacion, evita_mirar: evitaMirar }
          : undefined,
      );

      setPaso(siguiente);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Algo no se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  /**
   * Salir del cuestionario sin contestarlo.
   *
   * Las cuentas que retienen (2026-09-18) usan EOS para cargar ventas y compras de
   * un negocio hablando, no las finanzas personales: obligar a pasar por seis
   * pantallas de plata personal antes del chat es la manera más segura de que
   * alguien no llegue nunca al chat. Queda completado para que el login no lo
   * vuelva a mostrar.
   */
  async function saltarAlChat() {
    setError("");
    setGuardando(true);

    try {
      await marcarPaso("completado");
      onListo?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar el cambio.");
    } finally {
      setGuardando(false);
    }
  }

  /**
   * El camino del negocio (fila D3 del plan de diferenciación): elegir el
   * rubro y directo al chat, con ejemplos de ese rubro.
   *
   * Antes el primer paso era el cuestionario de plata personal y el negocio
   * era un botón secundario. Los datos dicen lo contrario: quienes se quedan
   * usan EOS para su negocio, y 3 de 5 cuentas reales nunca recibieron valor.
   * El cuestionario sigue intacto, en su propio camino.
   *
   * Con "las dos cosas" el rubro no termina la conversación: sigue el
   * cuestionario de plata personal, que es lo que esa opción prometió.
   *
   * El rubro va a los metadatos de la cuenta. Si no se pudo guardar, se sigue
   * igual: sin rubro, el chat muestra los ejemplos generales.
   */
  async function empezarConNegocio(clave: string) {
    setError("");
    setRubroElegido(clave);
    setGuardando(true);

    try {
      const { error: errorRubro } = await createClient().auth.updateUser({ data: { rubro: clave } });
      if (errorRubro) console.error("Onboarding: no se pudo guardar el rubro:", errorRubro.message);

      if (tambienPersonal) {
        await marcarPaso("cuentas");
        setPaso("cuentas");
        return;
      }

      await marcarPaso("completado");
      onListo?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar el cambio.");
      setRubroElegido(null);
    } finally {
      setGuardando(false);
    }
  }

  function retroceder() {
    // Desde los rubros se vuelve a la elección, que es de dónde se llegó:
    // `rubro` no está en ORDEN y su índice sería -1.
    if (paso === "rubro") {
      setPaso("bienvenida");
      return;
    }

    const indice = secuencia.indexOf(paso);
    if (indice > 0) setPaso(secuencia[indice - 1]);
  }

  if (cargando) {
    return (
      <div className="card fin-card">
        <p className="empty-note">Un segundo…</p>
      </div>
    );
  }

  const indice = secuencia.indexOf(paso);
  const cuentasCiegas = cuentas.filter((c) => c.nombre.trim() && !c.recibe_avisos).length;
  /** Las dos pantallas de elección no son parte del "N de 8". */
  const enCuestionario = paso !== "bienvenida" && paso !== "rubro";

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <ShieldCheck size={14} />
          EMPECEMOS
        </span>
        {/* En la elección y en los rubros no: "1 de 8" le haría creer al dueño
            de un negocio que le esperan ocho pasos, cuando a él le alcanza con
            un toque. */}
        {enCuestionario && (
          <span className="fin-setup-progreso">
            {indice + 1} de {secuencia.length}
          </span>
        )}
      </div>

      {enCuestionario && (
        <div className="fin-setup-barra">
          <div
            className="fin-setup-barra-fill"
            style={{ width: `${((indice + 1) / secuencia.length) * 100}%` }}
          />
        </div>
      )}

      {/*
       * Los tres caminos, con el mismo peso.
       *
       * Antes el negocio era el camino principal y la plata personal un link
       * chico abajo. EOS sirve igual a un negocio que a una persona —la plata
       * de cada ámbito ya vive separada por columna— y dejar uno de los dos
       * como letra chica escondía la mitad del producto. "Las dos cosas" es el
       * caso real de quien tiene un negocio Y quiere ordenar lo suyo: empieza
       * por el rubro y sigue con el cuestionario.
       */}
      {paso === "bienvenida" && (
        <>
          <div className="fin-setup-pregunta">¿Qué querés ordenar?</div>
          <div className="fin-setup-ayuda">
            Las tres valen lo mismo. Nunca mezclo tu plata personal con la del negocio, elijas lo
            que elijas.
          </div>

          <div className="onb-caminos">
            <button
              type="button"
              className="onb-camino onb-camino-negocio"
              onClick={() => {
                setTambienPersonal(false);
                setPaso("rubro");
              }}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <ShoppingBag size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">Mi negocio</span>
                <span className="onb-camino-sub">
                  Elegís el rubro y anotás tu primera venta, con tu stock y tu caja.
                </span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>

            <button
              type="button"
              className="onb-camino onb-camino-personal"
              onClick={() => void avanzar()}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <PiggyBank size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">Mi plata personal</span>
                <span className="onb-camino-sub">
                  Cuentas, ingresos, gastos fijos y deudas. Una sola vez, sin juzgarte.
                </span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>

            <button
              type="button"
              className="onb-camino onb-camino-ambos"
              onClick={() => {
                setTambienPersonal(true);
                setPaso("rubro");
              }}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <Columns2 size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">Las dos cosas</span>
                <span className="onb-camino-sub">
                  Empezamos por el negocio y después ordenamos tu plata, por separado.
                </span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>
          </div>
        </>
      )}

      {paso === "rubro" && (
        <>
          <div className="fin-setup-pregunta">¿A qué se dedica tu negocio?</div>
          <div className="fin-setup-ayuda">
            Elegí lo más parecido y empezamos hablando: me contás una venta como se la contarías a
            alguien de confianza y yo la anoto, con tu stock y tu caja.
          </div>
          <div className="chip-row onb-rubros" role="group" aria-label="Rubro de tu negocio">
            {RUBROS.map((r) => (
              <button
                key={r.clave}
                type="button"
                className={`chip${rubroElegido === r.clave ? " active" : ""}`}
                onClick={() => void empezarConNegocio(r.clave)}
                disabled={guardando}
              >
                {r.etiqueta}
              </button>
            ))}
          </div>
          {tambienPersonal && (
            <div className="fin-setup-ayuda">
              Después del rubro seguimos con tu plata personal, como elegiste.
            </div>
          )}
        </>
      )}

      {paso === "cuentas" && (
        <>
          <div className="fin-setup-pregunta">¿Cuánta plata tenés hoy?</div>
          <div className="fin-setup-ayuda">
            Banco, cooperativa, billetera o efectivo. Con un saldo aproximado ya puedo decirte
            cuánto tenés libre de verdad.
          </div>

          <div className="onb-lista">
            {cuentas.map((cuenta, i) => (
              <div key={i} className="onb-fila">
                <input
                  className="onb-campo onb-input"
                  placeholder="Nombre (ej. Cuenta Banco GNB)"
                  value={cuenta.nombre}
                  onChange={(e) =>
                    setCuentas((prev) =>
                      prev.map((c, j) => (j === i ? { ...c, nombre: e.target.value } : c)),
                    )
                  }
                />
                <select
                  className="onb-campo onb-select"
                  value={cuenta.tipo}
                  onChange={(e) =>
                    setCuentas((prev) =>
                      prev.map((c, j) => (j === i ? { ...c, tipo: e.target.value } : c)),
                    )
                  }
                >
                  {TIPOS_CUENTA.map((t) => (
                    <option key={t.valor} value={t.valor}>
                      {t.etiqueta}
                    </option>
                  ))}
                </select>
                {cuenta.tipo !== "tarjeta_credito" && (
                  <input
                    className="onb-campo onb-monto"
                    inputMode="decimal"
                    placeholder={cuenta.moneda === "USD" ? "Saldo US$" : "Saldo ₲"}
                    aria-label={`Saldo de ${cuenta.nombre || "la cuenta"}`}
                    value={cuenta.saldo}
                    onChange={(e) =>
                      setCuentas((prev) =>
                        prev.map((c, j) => (j === i ? { ...c, saldo: e.target.value } : c)),
                      )
                    }
                  />
                )}
                <label className="onb-check">
                  <input
                    type="checkbox"
                    checked={cuenta.recibe_avisos}
                    onChange={(e) =>
                      setCuentas((prev) =>
                        prev.map((c, j) => (j === i ? { ...c, recibe_avisos: e.target.checked } : c)),
                      )
                    }
                  />
                  Me llegan avisos por correo
                </label>
                {cuentas.length > 1 && (
                  <button
                    type="button"
                    className="fin-toggle onb-quitar"
                    onClick={() => setCuentas((prev) => prev.filter((_, j) => j !== i))}
                    aria-label="Quitar cuenta"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="fin-toggle"
            onClick={() => setCuentas((prev) => [...prev, { ...CUENTA_VACIA }])}
          >
            <Plus size={13} /> Agregar otra
          </button>

          <button type="button" className="fin-toggle" onClick={() => void saltarAlChat()} disabled={guardando}>
            Prefiero mandarle a EOS un extracto o una foto
          </button>

          {cuentasCiegas > 0 && (
            <p className="fin-setup-ayuda onb-honestidad">
              <Landmark size={13} /> De {cuentasCiegas === 1 ? "esa cuenta" : `esas ${cuentasCiegas} cuentas`} no
              voy a ver los movimientos. Te lo voy a decir cada vez que te muestre un número, para que
              sepas qué parte estoy mirando.
            </p>
          )}
        </>
      )}

      {(paso === "ingresos" || paso === "gastos_fijos") && (
        <ListaFijos
          tipo={paso === "ingresos" ? "ingreso" : "gasto"}
          fijos={fijos}
          setFijos={setFijos}
        />
      )}

      {paso === "deudas" && (
        <>
          <div className="fin-setup-pregunta">¿A quién le debés hoy?</div>
          <div className="fin-setup-ayuda">
            No es para juzgarte. Es para poder avisarte antes de que una cuota te agarre corto, y
            para armarte un plan cuando haga falta. Si no debés nada, seguí de largo.
          </div>

          <div className="onb-lista">
            {deudas.map((deuda, i) => (
              <div key={deuda.id ?? i} className="onb-fila onb-fila-deuda">
                <input
                  className="onb-campo onb-input"
                  placeholder="¿A quién? (ej. Banco Itaú)"
                  value={deuda.acreedor}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, acreedor: e.target.value } : d)),
                    )
                  }
                />
                <select
                  className="onb-campo onb-select"
                  value={deuda.tipo}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) => prev.map((d, j) => (j === i ? { ...d, tipo: e.target.value } : d)))
                  }
                >
                  {TIPOS_DEUDA.map((t) => (
                    <option key={t.valor} value={t.valor}>
                      {t.etiqueta}
                    </option>
                  ))}
                </select>
                <input
                  className="onb-campo onb-monto"
                  inputMode="decimal"
                  placeholder="Saldo ₲"
                  value={deuda.saldo_declarado}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, saldo_declarado: e.target.value } : d)),
                    )
                  }
                />
                <input
                  className="onb-campo onb-monto"
                  inputMode="decimal"
                  placeholder="Cuota ₲"
                  value={deuda.cuota_monto}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, cuota_monto: e.target.value } : d)),
                    )
                  }
                />
                <input
                  className="onb-campo onb-dia"
                  inputMode="numeric"
                  placeholder="Día"
                  value={deuda.cuota_dia}
                  disabled={Boolean(deuda.id)}
                  onChange={(e) =>
                    setDeudas((prev) =>
                      prev.map((d, j) => (j === i ? { ...d, cuota_dia: e.target.value } : d)),
                    )
                  }
                />
                <label className="onb-check">
                  <input
                    type="checkbox"
                    checked={deuda.preocupa}
                    disabled={Boolean(deuda.id)}
                    onChange={(e) =>
                      setDeudas((prev) =>
                        prev.map((d, j) => (j === i ? { ...d, preocupa: e.target.checked } : d)),
                      )
                    }
                  />
                  Esta es la que más me preocupa
                </label>
                {!deuda.id && deudas.length > 1 && (
                  <button
                    type="button"
                    className="fin-toggle onb-quitar"
                    onClick={() => setDeudas((prev) => prev.filter((_, j) => j !== i))}
                    aria-label="Quitar deuda"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <button
            type="button"
            className="fin-toggle"
            onClick={() => setDeudas((prev) => [...prev, { ...DEUDA_VACIA }])}
          >
            <Plus size={13} /> Agregar otra
          </button>

          <p className="fin-setup-ayuda onb-honestidad">
            El saldo queda anotado con la fecha de hoy. No lo voy a recalcular por mi cuenta: cuando
            cambie, me lo decís y listo.
          </p>
        </>
      )}

      {paso === "preocupaciones" && (
        <>
          <div className="fin-setup-pregunta">¿Qué es lo que más te preocupa?</div>
          <div className="fin-setup-ayuda">
            Escribilo como se te ocurra. Me sirve para saber por dónde empezar y de qué no hablarte
            de entrada.
          </div>
          <textarea
            className="onb-campo onb-texto"
            rows={3}
            value={preocupacion}
            onChange={(e) => setPreocupacion(e.target.value)}
            placeholder="Ej. llegar al 20 sin plata para los sueldos"
          />

          <div className="fin-setup-pregunta onb-pregunta-secundaria">
            ¿Hay algo que preferís no mirar?
          </div>
          <div className="fin-setup-ayuda">
            Todos tenemos algo. Si me lo decís, me encargo yo y te aviso solo cuando haga falta.
          </div>
          <textarea
            className="onb-campo onb-texto"
            rows={2}
            value={evitaMirar}
            onChange={(e) => setEvitaMirar(e.target.value)}
            placeholder="Ej. el resumen de la tarjeta"
          />
        </>
      )}

      {paso === "correo" && (
        <>
          <div className="fin-setup-pregunta">Y esto es lo último que necesito de vos</div>
          <div className="fin-setup-ayuda">
            Reenviá a esta dirección los avisos que te manda el banco. Con eso registro los
            movimientos solos, sin que vuelvas a escribir un número.
          </div>
          <FinanzasBuzon />
        </>
      )}

      {paso === "cierre" && (() => {
        const suma = (t: "ingreso" | "gasto") =>
          fijos.filter((f) => f.tipo === t).reduce((a, f) => a + montoSeguro(f.monto), 0);
        const entra = suma("ingreso");
        const sale = suma("gasto");
        const sobra = entra - sale;
        const hayNumeros = entra > 0;

        if (saldoLibre === undefined) {
          return <p className="empty-note" role="status">Calculando tu Saldo Libre Real…</p>;
        }
        const cuota = deudas.filter((d) => d.acreedor.trim()).reduce((a, d) => a + montoSeguro(d.cuota_monto), 0);

        return (
          <>
            <div className="fin-setup-pregunta">
              {saldoLibre
                ? "Este es tu Saldo Libre Real."
                : hayNumeros
                  ? "Este es tu mes, en limpio."
                  : "Listo. Empezamos cuando quieras."}
            </div>
            {saldoLibre && (
              <>
                <div className="fin-rows onb-resumen">
                  <div className="fin-row">
                    <span className="fin-row-label">Tenés hoy</span>
                    <span className="fin-row-value">{formatearMonto(saldoLibre.tenes, saldoLibre.moneda)}</span>
                  </div>
                  <div className="fin-row">
                    <span className="fin-row-label">Ya comprometido</span>
                    <span className="fin-row-value">
                      {formatearMonto(saldoLibre.tenes - saldoLibre.libre, saldoLibre.moneda)}
                    </span>
                  </div>
                  <div className="fin-row">
                    <span className="fin-row-label">
                      <b>{saldoLibre.libre >= 0 ? "Saldo Libre Real" : "Te falta para cubrir lo que viene"}</b>
                    </span>
                    <span className="fin-row-value">
                      <b>{formatearMonto(Math.abs(saldoLibre.libre), saldoLibre.moneda)}</b>
                    </span>
                  </div>
                </div>
                <div className="fin-setup-ayuda">
                  Es lo que tenés menos lo que ya sabés que vas a pagar. Cambia con cada gasto que me cuentes.
                </div>
              </>
            )}
            {saldoLibre ? null : hayNumeros ? (
              <>
                <div className="fin-rows onb-resumen">
                  <div className="fin-row">
                    <span className="fin-row-label">Entra por mes</span>
                    <span className="fin-row-value">{gs(entra)}</span>
                  </div>
                  <div className="fin-row">
                    <span className="fin-row-label">Sale sí o sí</span>
                    <span className="fin-row-value">{gs(sale)}</span>
                  </div>
                  {cuota > 0 && (
                    <div className="fin-row">
                      <span className="fin-row-label">Cuotas de deudas</span>
                      <span className="fin-row-value">{gs(cuota)}</span>
                    </div>
                  )}
                  <div className="fin-row">
                    <span className="fin-row-label">
                      <b>{sobra - cuota >= 0 ? "Te queda para vivir" : "Te falta para llegar"}</b>
                    </span>
                    <span className="fin-row-value">
                      <b>{gs(Math.abs(sobra - cuota))}</b>
                    </span>
                  </div>
                </div>
                <div className="fin-setup-ayuda">
                  {sobra - cuota >= 0
                    ? "Desde acá, cada gasto que me cuentes —por chat o por WhatsApp— baja de esa cifra y te aviso si el mes se pone justo."
                    : "No es para asustarte: es para que lo veas a tiempo. En tu panel armamos juntos por dónde ajustar."}
                </div>
              </>
            ) : (
              <div className="fin-setup-ayuda">
                Todavía no me dijiste cuánto tenés, así que no puedo calcular tu Saldo Libre Real. Podés
                volver atrás y ponerlo, o contármelo después por el chat.
              </div>
            )}
            {!sumarMas && (
              <button type="button" className="fin-toggle" onClick={() => void sumarMasDatos()} disabled={guardando}>
                <Plus size={13} /> Sumar mis ingresos, deudas y avisos del banco (opcional, 2 minutos)
              </button>
            )}
          </>
        );
      })()}

      {error && <p className="fin-setup-error" role="alert">{error}</p>}

      {/*
       * En la elección no hay pie: los tres caminos SON las acciones. En los
       * rubros, solo volver — elegir uno ya avanza.
       */}
      {paso === "bienvenida" ? null : paso === "rubro" ? (
        <div className="fin-setup-acciones">
          <button type="button" className="fin-toggle" onClick={retroceder} disabled={guardando}>
            <ArrowLeft size={13} />
            Atrás
          </button>
          {guardando && rubroElegido && (
            <span className="fin-setup-ayuda">
              <Loader2 size={12} className="fin-spin onb-icono" />
              {tambienPersonal ? "Guardando…" : "Preparando tu chat…"}
            </span>
          )}
        </div>
      ) : (
      <div className="fin-setup-acciones">
        {indice > 0 ? (
          <button type="button" className="fin-toggle" onClick={retroceder} disabled={guardando}>
            <ArrowLeft size={13} />
            Atrás
          </button>
        ) : (
          <button type="button" className="fin-toggle" onClick={() => void saltarAlChat()} disabled={guardando}>
            Prefiero empezar hablando con EOS
          </button>
        )}

        <button type="button" className="reco-btn" onClick={() => void avanzar()} disabled={guardando}>
          {guardando ? (
            <>
              <Loader2 size={12} className="fin-spin onb-icono" />
              Guardando…
            </>
          ) : paso === "cierre" ? (
            <>
              <Check size={12} className="onb-icono" />
              Empezar
            </>
          ) : (
            <>
              Seguir
              <ArrowRight size={12} className="onb-icono onb-icono-der" />
            </>
          )}
        </button>
      </div>
      )}
    </div>
  );
}

/** El monto para mostrar un total: lo que no se entiende ya lo avisó el guardado. */
function montoSeguro(crudo: string): number {
  try {
    return leerMontoEscrito(crudo, "") ?? 0;
  } catch {
    return 0;
  }
}

/**
 * Ingresos y gastos fijos comparten pantalla y tabla, pero se preguntan por
 * separado. Mezclarlos en una sola lista obligaría al usuario a clasificar cada
 * renglón, que es trabajo de EOS, no suyo.
 */
function ListaFijos({
  tipo,
  fijos,
  setFijos,
}: {
  tipo: "ingreso" | "gasto";
  fijos: Fijo[];
  setFijos: React.Dispatch<React.SetStateAction<Fijo[]>>;
}) {
  const propios = fijos.map((f, i) => ({ f, i })).filter(({ f }) => f.tipo === tipo);

  const pregunta =
    tipo === "ingreso" ? "¿De dónde entra tu plata?" : "¿Qué se te va todos los meses, sí o sí?";
  const ayuda =
    tipo === "ingreso"
      ? "Sueldo, cobros de clientes, alquileres que cobrás. Con el monto aproximado y el día alcanza."
      : "Alquiler, colegio, sueldos, servicios. Con uno alcanza para empezar.";

  function agregar() {
    setFijos((prev) => [...prev, { tipo, descripcion: "", monto: "", dia_del_mes: "" }]);
  }

  return (
    <>
      <div className="fin-setup-pregunta">{pregunta}</div>
      <div className="fin-setup-ayuda">{ayuda}</div>

      <div className="onb-lista">
        {propios.length === 0 && <p className="empty-note">Todavía no cargaste ninguno.</p>}

        {propios.map(({ f, i }) => (
          <div key={i} className="onb-fila">
            <input
              className="onb-campo onb-input"
              placeholder={tipo === "ingreso" ? "Ej. Sueldo" : "Ej. Alquiler"}
              value={f.descripcion}
              onChange={(e) =>
                setFijos((prev) =>
                  prev.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)),
                )
              }
            />
            <input
              className="onb-campo onb-monto"
              inputMode="decimal"
              placeholder="Monto ₲"
              value={f.monto}
              onChange={(e) =>
                setFijos((prev) => prev.map((x, j) => (j === i ? { ...x, monto: e.target.value } : x)))
              }
            />
            <input
              className="onb-campo onb-dia"
              inputMode="numeric"
              placeholder="Día"
              value={f.dia_del_mes}
              onChange={(e) =>
                setFijos((prev) =>
                  prev.map((x, j) => (j === i ? { ...x, dia_del_mes: e.target.value } : x)),
                )
              }
            />
            <button
              type="button"
              className="fin-toggle onb-quitar"
              onClick={() => setFijos((prev) => prev.filter((_, j) => j !== i))}
              aria-label="Quitar"
            >
              <Trash2 size={13} />
            </button>
          </div>
        ))}
      </div>

      <button type="button" className="fin-toggle" onClick={agregar}>
        <Plus size={13} /> Agregar {tipo === "ingreso" ? "un ingreso" : "un gasto"}
      </button>
    </>
  );
}
