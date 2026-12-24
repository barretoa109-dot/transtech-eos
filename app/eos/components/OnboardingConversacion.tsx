"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  PiggyBank,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  Upload,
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
import { MAX_BASE64_TOTAL } from "@/lib/eos/adjuntos";
import { hoyEnParaguay } from "@/lib/fecha";
import { formatearMonto } from "@/lib/finanzas/formato";
import type { ResultadoLectura } from "@/lib/finanzas/leerExtracto";
import { convertirArchivoABase64 } from "../services/uploads";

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
  | "cuentas"
  | "ingresos"
  | "gastos_fijos"
  | "deudas"
  | "preocupaciones"
  | "correo"
  | "cierre";

/*
 * Las tres acciones, en el orden del documento rector (23/12/2026): cargar un
 * extracto o una foto, registrar un vencimiento y elegir Personal o Negocio.
 * Después, el cierre muestra el Saldo Libre Real.
 *
 * El ámbito se elige al final, así que hasta ahí nada se guarda en la base:
 * escribirlo antes como "personal" mezclaría la plata del negocio con la de la
 * casa. Mientras tanto vive en esta pestaña (`leerBorrador`).
 *
 * "bienvenida" es el nombre con que la base conoce a la elección. Se mantiene
 * porque WhatsApp lee el mismo paso y el servidor solo acepta los conocidos.
 */
const CORTO: Paso[] = ["cuentas", "gastos_fijos", "bienvenida", "cierre"];
/** Ya guardado en un ámbito: volver atrás es para corregir, no para elegir de nuevo. */
const CORRECCION: Paso[] = ["cuentas", "gastos_fijos", "cierre"];
/** "Sumar más" desde el cierre. Es de la plata personal. */
const EXTRAS: Paso[] = ["ingresos", "deudas", "preocupaciones", "correo"];
const SECUENCIA_EXTRAS: Paso[] = [...EXTRAS, "cierre"];

type Modo = "personal" | "negocio";

type Borrador = { usuario: string; paso: Paso; cuentas: Cuenta[]; vencimientos: Fijo[]; modo: Modo | null };
const CLAVE_BORRADOR = "eos-onboarding-borrador";

/** Lo que quedó a medio cargar en esta pestaña, solo si es de la misma persona. */
function leerBorrador(usuario: string | null): Borrador | null {
  if (!usuario) return null;
  try {
    const b = JSON.parse(sessionStorage.getItem(CLAVE_BORRADOR) ?? "null") as Borrador | null;
    return b?.usuario === usuario && Array.isArray(b.cuentas) && Array.isArray(b.vencimientos) ? b : null;
  } catch {
    return null;
  }
}

function guardarBorrador(borrador: Borrador | null) {
  try {
    if (borrador) sessionStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador));
    else sessionStorage.removeItem(CLAVE_BORRADOR);
  } catch {
    // Sin almacenamiento se pierde la comodidad de recargar, nada más.
  }
}

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;

const TIPOS_CUENTA = [
  { valor: "banco", etiqueta: "Banco" },
  { valor: "cooperativa", etiqueta: "Cooperativa" },
  { valor: "financiera", etiqueta: "Financiera" },
  { valor: "billetera", etiqueta: "Billetera" },
  { valor: "efectivo", etiqueta: "Efectivo" },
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
type SaldoLibre = { moneda: string; tenes: number; libre: number; faltantes?: string[] };

async function leerSaldoPersonal(): Promise<SaldoLibre | null> {
  const r = await fetch("/api/finanzas/estado", { cache: "no-store" });
  const e = r.ok ? await r.json() : null;
  return e?.configurado && !e.sin_datos
    ? { moneda: e.moneda, tenes: Number(e.saldo_estimado), libre: Number(e.disponible_real) }
    : null;
}

async function leerSaldoNegocio(): Promise<SaldoLibre | null> {
  const r = await fetch("/api/empresa/saldo-libre", { cache: "no-store" });
  const monedas = ((r.ok ? await r.json() : null)?.monedas ?? []) as {
    moneda: string;
    monto: number | null;
    caja: number | null;
    faltantes: string[];
  }[];
  const conCaja = monedas.filter((m) => m.monto !== null && m.caja !== null);
  const m = conCaja.find((x) => x.moneda === "PYG") ?? conCaja[0];
  return m ? { moneda: m.moneda, tenes: Number(m.caja), libre: Number(m.monto), faltantes: m.faltantes } : null;
}

type Deuda = {
  id?: string;
  acreedor: string;
  tipo: string;
  saldo_declarado: string;
  cuota_monto: string;
  cuota_dia: string;
  preocupa: boolean;
};

const CUENTA_VACIA: Cuenta = { nombre: "", tipo: "banco", saldo: "", moneda: "PYG" };
const VENCIMIENTO_VACIO: Fijo = { tipo: "gasto", descripcion: "", monto: "", dia_del_mes: "" };
const DEUDA_VACIA: Deuda = {
  acreedor: "",
  tipo: "prestamo",
  saldo_declarado: "",
  cuota_monto: "",
  cuota_dia: "",
  preocupa: false,
};

export default function OnboardingConversacion({ onListo }: { onListo?: (vista?: string) => void }) {
  const [paso, setPaso] = useState<Paso>("cuentas");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [rubroElegido, setRubroElegido] = useState<string | null>(null);
  /** El ámbito en que ya quedó guardado lo cargado. `null` hasta elegirlo. */
  const [modo, setModo] = useState<Modo | null>(null);
  /** Quien eligió "sumar más" en el cierre recorre también deudas, preocupaciones y correo. */
  const [sumarMas, setSumarMas] = useState(false);

  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [vencimientos, setVencimientos] = useState<Fijo[]>([{ ...VENCIMIENTO_VACIO }]);
  const [leyendo, setLeyendo] = useState(false);
  /** Qué pasó con el archivo que subió, en una frase. */
  const [avisoLectura, setAvisoLectura] = useState("");
  const usuarioRef = useRef<string | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  /** `undefined` mientras se calcula; `null` si no hay saldo con qué calcular. */
  const [saldoLibre, setSaldoLibre] = useState<SaldoLibre | null | undefined>(undefined);
  const [fijos, setFijos] = useState<Fijo[]>([]);
  /** El guardado de fijos reemplaza la lista: sin haberla leído, la borraría. */
  const fijosLeidosRef = useRef(false);
  const [deudas, setDeudas] = useState<Deuda[]>([{ ...DEUDA_VACIA }]);
  const [preocupacion, setPreocupacion] = useState("");
  const [evitaMirar, setEvitaMirar] = useState("");

  // Se retoma donde quedó. Es lo que permite que abandonar a la mitad no sea
  // perder todo, y por lo tanto que la conversación pueda ser "una sola".
  useEffect(() => {
    let activo = true;

    Promise.all([
      fetch("/api/onboarding", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      leerFijosGuardados().catch(() => null),
      fetch("/api/finanzas/deudas", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)),
      createClient()
        .auth.getSession()
        .then(({ data }) => data.session?.user.id ?? null)
        .catch(() => null),
    ])
      .then(([onb, fjs, dds, usuario]) => {
        if (!activo) return;

        const guardado = onb?.onboarding?.paso as Paso | "completado" | undefined;
        const borrador = guardado === "completado" ? null : leerBorrador(usuario);
        usuarioRef.current = usuario;

        if (borrador) {
          setCuentas(borrador.cuentas);
          if (borrador.vencimientos.length > 0) setVencimientos(borrador.vencimientos);
          setModo(borrador.modo);
        }

        if (guardado && EXTRAS.includes(guardado as Paso)) {
          setPaso(guardado as Paso);
          setModo("personal");
          setSumarMas(true);
        } else if (guardado === "cierre") {
          setPaso("cierre");
          setModo(borrador?.modo ?? "personal");
        } else if (borrador && CORTO.includes(borrador.paso) && borrador.paso !== "cierre") {
          // Lo que todavía no se guardó solo se puede retomar si sigue en esta pestaña.
          setPaso(borrador.paso);
        }
        setPreocupacion(onb?.onboarding?.preocupacion_principal ?? "");
        setEvitaMirar(onb?.onboarding?.evita_mirar ?? "");

        if (fjs) {
          setFijos(fjs);
          fijosLeidosRef.current = true;
        }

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

  // El borrador sigue a la pantalla. Se borra al terminar.
  useEffect(() => {
    if (cargando || !usuarioRef.current) return;
    guardarBorrador({ usuario: usuarioRef.current, paso, cuentas, vencimientos, modo });
  }, [cargando, paso, cuentas, vencimientos, modo]);

  /** La primera acción: leer el saldo de un extracto o una foto. */
  async function leerArchivo(archivo: File | undefined) {
    if (!archivo) return;
    setError("");
    setAvisoLectura("");
    setLeyendo(true);

    // Si no salió del archivo, el saldo se pregunta: ese es el único caso en que hace falta.
    const preguntar = (aviso: string, parcial: Partial<Cuenta> = {}) => {
      setAvisoLectura(aviso);
      setCuentas((prev) =>
        prev.some((c) => !c.saldo.trim()) ? prev : [...prev, { ...CUENTA_VACIA, ...parcial }],
      );
    };

    try {
      if (!archivo.type.startsWith("image/") && archivo.type !== "application/pdf") {
        throw new Error("Subí una foto o un PDF.");
      }
      const listo = await convertirArchivoABase64(archivo);
      if (listo.base64.length > MAX_BASE64_TOTAL) {
        throw new Error("El archivo es muy pesado. Probá con una foto o captura del saldo.");
      }

      const res = await fetch("/api/onboarding/extracto", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo: listo.tipo, base64: listo.base64 }),
      });
      const cuerpo = (await res.json().catch(() => null)) as (ResultadoLectura & { error?: string }) | null;
      if (!res.ok || !cuerpo) throw new Error(cuerpo?.error ?? "No pude leer el archivo. Probá de nuevo.");

      if (cuerpo.estado === "sin_lectura") {
        preguntar("No pude leer el archivo. Decime cuánto tenés y seguimos.");
        return;
      }
      if (cuerpo.estado === "no_es_extracto") {
        preguntar("Ahí no encontré una cuenta. Probá con otra foto, o decime cuánto tenés.");
        return;
      }

      const { saldo, moneda, fecha, entidad, tipo, es_tarjeta } = cuerpo.extracto;
      if (es_tarjeta) {
        preguntar("Eso es lo que debés, no lo que tenés. Decime cuánta plata tenés hoy.");
        return;
      }
      if (saldo === null) {
        preguntar("Leí el archivo, pero no veo el saldo con claridad. Decime cuánto tenés.", {
          nombre: entidad ?? "",
          tipo,
        });
        return;
      }

      const nueva: Cuenta = {
        nombre: entidad ?? "",
        tipo,
        moneda,
        saldo: aTextoEditable(saldo),
        saldo_el: fecha,
      };
      setCuentas((prev) =>
        prev.some((c) => c.nombre === nueva.nombre && c.saldo === nueva.saldo && c.moneda === moneda)
          ? prev
          : [...prev.filter((c) => c.id || c.nombre.trim() || c.saldo.trim()), nueva],
      );
      setAvisoLectura(
        `Leí ${formatearMonto(saldo, moneda)}${fecha ? ` al ${fechaCorta(fecha)}` : ""}. Si hoy tenés otro monto, corregilo.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pude leer el archivo. Probá de nuevo.");
    } finally {
      setLeyendo(false);
    }
  }

  /** Escribe saldo y vencimiento en el ámbito elegido. Repetirlo actualiza, no duplica. */
  async function asignar(destino: Modo) {
    const cuentasListas = cuentasParaGuardar(cuentas);
    const vencimientosListos = fijosParaGuardar(vencimientos);

    const res = await fetch("/api/onboarding/asignar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ modo: destino, cuentas: cuentasListas, vencimientos: vencimientosListos }),
    });
    const cuerpo = (await res.json().catch(() => null)) as {
      error?: string;
      cuentas?: string[];
      vencimientos?: string[];
    } | null;
    if (!res.ok) throw new Error(cuerpo?.error ?? "No pudimos guardar tus datos. Probá de nuevo.");

    // Con el id de cada renglón, una corrección posterior cae en la misma fila.
    setModo(destino);
    setCuentas(
      cuentasListas.map((c, i) => ({
        id: cuerpo?.cuentas?.[i],
        nombre: c.nombre,
        tipo: c.tipo,
        moneda: c.moneda,
        saldo: aTextoEditable(c.saldo_declarado),
        saldo_el: c.saldo_declarado_el,
      })),
    );
    if (vencimientosListos.length > 0) {
      setVencimientos(
        vencimientosListos.map((v, i) => ({
          id: cuerpo?.vencimientos?.[i],
          tipo: "gasto",
          descripcion: v.descripcion,
          monto: aTextoEditable(v.monto),
          dia_del_mes: String(v.dia_del_mes),
        })),
      );
    }
  }

  /** La tercera acción. Es la que guarda todo lo anterior. */
  async function elegirModo(destino: Modo) {
    setError("");
    setGuardando(true);
    try {
      await asignar(destino);
      await marcarPaso("cierre");
      setPaso("cierre");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Algo no se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  async function guardarFijos() {
    if (!fijosLeidosRef.current) throw new Error("No pudimos leer lo que ya tenías cargado. Recargá la página.");
    const res = await fetch("/api/finanzas/fijos", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fijos: fijosParaGuardar(fijos) }),
    });
    if (!res.ok) throw new Error("No pudimos guardar tus ingresos.");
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
    (modo === "negocio" ? leerSaldoNegocio() : leerSaldoPersonal())
      .then((s) => {
        if (vigente) setSaldoLibre(s);
      })
      .catch(() => {
        if (vigente) setSaldoLibre(null);
      });
    return () => {
      vigente = false;
      // Al volver al cierre se calcula de nuevo: no se muestra un número viejo.
      setSaldoLibre(undefined);
    };
  }, [paso, modo]);

  const secuencia = sumarMas ? SECUENCIA_EXTRAS : modo ? CORRECCION : CORTO;

  /** Desde el cierre: seguir con ingresos, deudas, preocupaciones y avisos del banco. */
  async function sumarMasDatos() {
    setError("");
    setGuardando(true);
    try {
      // Se vuelve a leer: el vencimiento recién guardado ya está en esa lista.
      setFijos(await leerFijosGuardados());
      fijosLeidosRef.current = true;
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

      if (paso === "cuentas") cuentasParaGuardar(cuentas);
      if (paso === "gastos_fijos") {
        if (modo) await asignar(modo);
        else fijosParaGuardar(vencimientos);
      }
      if (paso === "ingresos") await guardarFijos();
      if (paso === "deudas") await guardarDeudas();

      if (paso === "cierre") {
        await marcarPaso("completado");
        guardarBorrador(null);
        // Lo personal cae en su panel, con el número a la vista; el negocio, en
        // el chat, que es donde se anota la primera venta.
        onListo?.(modo === "negocio" ? undefined : "p-inicio");
        return;
      }

      // Antes de elegir el ámbito el avance vive en el borrador. Marcarlo en el
      // servidor haría que WhatsApp tome el próximo mensaje como una respuesta.
      if (sumarMas) {
        await marcarPaso(
          siguiente,
          paso === "preocupaciones"
            ? { preocupacion_principal: preocupacion, evita_mirar: evitaMirar }
            : undefined,
        );
      }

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
      guardarBorrador(null);
      onListo?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar el cambio.");
    } finally {
      setGuardando(false);
    }
  }

  /**
   * El rubro va a los metadatos de la cuenta y solo cambia los ejemplos del
   * chat. Es opcional y va después del número: no es una de las tres acciones.
   */
  async function elegirRubro(clave: string) {
    setRubroElegido(clave);
    const { error: errorRubro } = await createClient().auth.updateUser({ data: { rubro: clave } });
    if (errorRubro) {
      console.error("Onboarding: no se pudo guardar el rubro:", errorRubro.message);
      setRubroElegido(null);
    }
  }

  function retroceder() {
    setError("");
    const indice = secuencia.indexOf(paso);
    if (indice > 0) setPaso(secuencia[indice - 1]);
    // El primero de los extras vuelve al cierre, que es desde donde se llegó.
    else if (sumarMas) setPaso("cierre");
  }

  if (cargando) {
    return (
      <div className="card fin-card">
        <p className="empty-note">Un segundo…</p>
      </div>
    );
  }

  const indice = secuencia.indexOf(paso);
  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <ShieldCheck size={14} />
          EMPECEMOS
        </span>
        {/* El cierre es el resultado, no una acción más: no se cuenta. */}
        {paso !== "cierre" && (
          <span className="fin-setup-progreso">
            {indice + 1} de {secuencia.length - 1}
          </span>
        )}
      </div>

      <div className="fin-setup-barra">
        <div
          className="fin-setup-barra-fill"
          style={{ width: `${((indice + 1) / secuencia.length) * 100}%` }}
        />
      </div>

      {paso === "bienvenida" && (
        <>
          <div className="fin-setup-pregunta">¿Esta plata es tuya o de tu negocio?</div>
          <div className="fin-setup-ayuda">
            Ahí guardo lo que cargaste. Nunca mezclo tu plata personal con la del negocio, y después
            podés sumar la otra.
          </div>

          <div className="onb-caminos">
            <button
              type="button"
              className="onb-camino onb-camino-personal"
              onClick={() => void elegirModo("personal")}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <PiggyBank size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">Personal</span>
                <span className="onb-camino-sub">Tu plata y los gastos de tu casa.</span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>

            <button
              type="button"
              className="onb-camino onb-camino-negocio"
              onClick={() => void elegirModo("negocio")}
              disabled={guardando}
            >
              <span className="onb-camino-icono">
                <ShoppingBag size={18} />
              </span>
              <span className="onb-camino-texto">
                <span className="onb-camino-titulo">Negocio</span>
                <span className="onb-camino-sub">La caja, las ventas y los pagos de tu negocio.</span>
              </span>
              <ArrowRight size={16} className="onb-camino-flecha" />
            </button>
          </div>
        </>
      )}

      {paso === "cuentas" && (
        <>
          <div className="fin-setup-pregunta">Mostrame un extracto o una foto de tu saldo.</div>
          <div className="fin-setup-ayuda">
            Sirve el PDF del banco o una captura de la app. Leo el saldo, su fecha y el nombre de la
            entidad.
          </div>
          <div className="fin-setup-ayuda">
            El archivo se envía a OpenAI para leerlo, y puede retenerlo hasta 30 días para controlar
            abusos. EOS no guarda el archivo: guarda estos datos cuando elegís Personal o Negocio.
          </div>

          <button
            type="button"
            className="reco-btn"
            onClick={() => archivoRef.current?.click()}
            disabled={leyendo || guardando}
          >
            {leyendo ? (
              <>
                <Loader2 size={12} className="fin-spin onb-icono" /> Leyendo tu saldo…
              </>
            ) : (
              <>
                <Upload size={12} className="onb-icono" /> {cuentas.length > 0 ? "Subir otro" : "Subir extracto o foto"}
              </>
            )}
          </button>
          <input
            ref={archivoRef}
            type="file"
            accept="image/*,application/pdf"
            hidden
            onChange={(e) => {
              const archivo = e.target.files?.[0];
              // Vaciarlo deja volver a elegir el mismo archivo si algo falló.
              e.target.value = "";
              void leerArchivo(archivo);
            }}
          />

          {avisoLectura && <p className="fin-setup-ayuda" role="status">{avisoLectura}</p>}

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
                <input
                  className="onb-campo onb-monto"
                  inputMode="decimal"
                  placeholder={cuenta.moneda === "USD" ? "Saldo US$" : "Saldo ₲"}
                  aria-label={`Saldo de ${cuenta.nombre || "la cuenta"}`}
                  value={cuenta.saldo}
                  onChange={(e) =>
                    setCuentas((prev) =>
                      // Un monto escrito a mano es de hoy, no de la fecha del extracto.
                      prev.map((c, j) => (j === i ? { ...c, saldo: e.target.value, saldo_el: null } : c)),
                    )
                  }
                />
                {!cuenta.id && (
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
            <Plus size={13} /> {cuentas.length > 0 ? "Agregar otra cuenta" : "Prefiero escribir cuánto tengo"}
          </button>

        </>
      )}

      {paso === "gastos_fijos" && (
        <ListaFijos
          tipo="gasto"
          pregunta="¿Qué es lo próximo que tenés que pagar?"
          ayuda="Alquiler, colegio, sueldos, una cuota. Con uno alcanza: lo descuento de tu saldo antes de que venza."
          fijos={vencimientos}
          setFijos={setVencimientos}
          conservarGuardados
        />
      )}

      {paso === "ingresos" && (
        <ListaFijos
          tipo="ingreso"
          pregunta="¿De dónde entra tu plata?"
          ayuda="Sueldo, cobros de clientes, alquileres que cobrás. Con el monto aproximado y el día alcanza."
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

        const saldoViejo = cuentas.map((c) => c.saldo_el ?? "").filter((f) => f && f < hoyEnParaguay()).sort()[0];

        if (saldoLibre === undefined) {
          return <p className="empty-note" role="status">Calculando tu Saldo Libre Real…</p>;
        }
        const cuota = deudas.filter((d) => d.acreedor.trim()).reduce((a, d) => a + montoSeguro(d.cuota_monto), 0);

        return (
          <>
            <div className="fin-setup-pregunta">
              {saldoLibre
                ? modo === "negocio"
                  ? "Este es el Saldo Libre Real de tu negocio."
                  : "Este es tu Saldo Libre Real."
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
                {saldoViejo && (
                  <div className="fin-setup-ayuda">
                    Parte del saldo de tu extracto, que es del {fechaCorta(saldoViejo)}. Si hoy tenés otro monto,
                    volvé atrás y corregilo.
                  </div>
                )}
                {saldoLibre.faltantes?.map((f) => (
                  <div key={f} className="fin-setup-ayuda">{f}</div>
                ))}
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
            {!sumarMas && modo !== "negocio" && (
              <button type="button" className="fin-toggle" onClick={() => void sumarMasDatos()} disabled={guardando}>
                <Plus size={13} /> Sumar mis ingresos, deudas y avisos del banco (opcional, 2 minutos)
              </button>
            )}
            {modo === "negocio" && (
              <>
                <div className="fin-setup-ayuda">¿A qué se dedica tu negocio? Es opcional, y me sirve para darte ejemplos.</div>
                <div className="chip-row onb-rubros" role="group" aria-label="Rubro de tu negocio">
                  {RUBROS.map((r) => (
                    <button
                      key={r.clave}
                      type="button"
                      className={`chip${rubroElegido === r.clave ? " active" : ""}`}
                      onClick={() => void elegirRubro(r.clave)}
                      disabled={guardando}
                    >
                      {r.etiqueta}
                    </button>
                  ))}
                </div>
              </>
            )}
          </>
        );
      })()}

      {error && <p className="fin-setup-error" role="alert">{error}</p>}

      <div className="fin-setup-acciones">
        {indice > 0 || sumarMas ? (
          <button type="button" className="fin-toggle" onClick={retroceder} disabled={guardando}>
            <ArrowLeft size={13} />
            Atrás
          </button>
        ) : (
          <button type="button" className="fin-toggle" onClick={() => void saltarAlChat()} disabled={guardando}>
            Prefiero empezar hablando con EOS
          </button>
        )}

        {/* En la elección, los dos caminos SON la acción. */}
        {paso !== "bienvenida" && (
          <button type="button" className="reco-btn" onClick={() => void avanzar()} disabled={guardando || leyendo}>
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
        )}
      </div>
    </div>
  );
}

/** Los fijos personales ya guardados, con su id para no perder lo ya pagado. */
async function leerFijosGuardados(): Promise<Fijo[]> {
  const r = await fetch("/api/finanzas/fijos", { cache: "no-store" });
  if (!r.ok) throw new Error("No pudimos leer lo que ya tenías cargado. Probá de nuevo.");
  const { fijos } = (await r.json()) as {
    fijos?: { id: string; tipo: "ingreso" | "gasto"; descripcion: string; monto: number; dia_del_mes: number }[];
  };
  return (fijos ?? []).map((f) => ({
    id: f.id,
    tipo: f.tipo,
    descripcion: f.descripcion,
    monto: aTextoEditable(f.monto),
    dia_del_mes: String(f.dia_del_mes),
  }));
}

/** "2026-11-30" como se escribe acá: 30/11/2026. */
function fechaCorta(iso: string): string {
  return iso.split("-").reverse().join("/");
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
  pregunta,
  ayuda,
  fijos,
  setFijos,
  conservarGuardados = false,
}: {
  tipo: "ingreso" | "gasto";
  pregunta: string;
  ayuda: string;
  fijos: Fijo[];
  setFijos: React.Dispatch<React.SetStateAction<Fijo[]>>;
  /** Donde guardar solo suma o corrige, "quitar" un renglón guardado no haría nada. */
  conservarGuardados?: boolean;
}) {
  const propios = fijos.map((f, i) => ({ f, i })).filter(({ f }) => f.tipo === tipo);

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
            {!(conservarGuardados && f.id) && (
              <button
                type="button"
                className="fin-toggle onb-quitar"
                onClick={() => setFijos((prev) => prev.filter((_, j) => j !== i))}
                aria-label="Quitar"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        ))}
      </div>

      <button type="button" className="fin-toggle" onClick={agregar}>
        <Plus size={13} /> Agregar {tipo === "ingreso" ? "un ingreso" : "un gasto"}
      </button>
    </>
  );
}
