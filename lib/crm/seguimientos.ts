/**
 * Qué clientes hay que retomar hoy, y por qué.
 *
 * ============================================================
 * EL CRM ACTIVO, NO PASIVO
 * ============================================================
 *
 * Un CRM pasivo es una agenda: guarda lo que le cargás. Este mira lo que ya pasó —
 * los mensajes, las actividades, las fechas— y le dice a la persona lo que se le está
 * escapando, en una frase concreta y con una acción lista:
 *
 *   "Hace 5 días que Carlos no responde a la propuesta de Gs. 3.500.000.
 *    Recomiendo hacer seguimiento hoy."
 *
 * ============================================================
 * QUÉ DETECTA
 * ============================================================
 *
 *   vencido / vence_hoy  Un seguimiento que la persona misma se puso (la próxima
 *                        interacción del cliente, una tarea, el próximo paso de una
 *                        oportunidad) y ya toca o ya pasó.
 *   sin_respuesta        Le escribimos por WhatsApp y no contestó. Si tiene una
 *                        propuesta abierta, dice cuál y de cuánto.
 *   estancada            Una oportunidad abierta sin ninguna novedad hace días.
 *   lead_sin_contactar   Alguien que escribió (o que se cargó como prospecto) y a quien
 *                        nadie le contestó todavía.
 *   cierre_proximo       Una oportunidad con fecha de cierre estimada que se acerca o ya
 *                        pasó, y todavía no se cerró.
 *   cobro_atrasado       Una venta a crédito vencida sin cobrarse (ítem 14 del documento EOS
 *                        2030, "Autonomous Business Operations": la cobranza que faltaba, al
 *                        mismo Nivel 2 de todo lo demás — EOS prepara el mensaje, nunca lo manda
 *                        solo). Reusa la misma antigüedad que ya calcula `lib/erp/cartera.ts`.
 *
 * ============================================================
 * LAS REGLAS QUE EVITAN EL RUIDO
 * ============================================================
 *
 * Una lista de "cosas que hacer" que siempre está llena se deja de leer. Por eso:
 *
 *   · UN aviso por cliente: el más urgente. Si Carlos está vencido y además sin
 *     respuesta, es un solo renglón (el más grave), no dos.
 *   · Cada aviso tiene una CLAVE que incluye lo que lo originó (la fecha del último
 *     mensaje, la fecha del seguimiento). Si la persona lo resuelve, o EOS le escribe,
 *     la clave cambia y el aviso no vuelve; si pasa algo nuevo, es otro aviso.
 *   · Lo que la persona marcó hecho, posponió o descartó se recuerda.
 *   · Nunca se inventa: sin fecha, sin mensaje o sin monto, la frase lo omite en vez de
 *     rellenarlo.
 *
 * Todo es puro: no lee la base ni el reloj. Quien lo llama trae los datos.
 */

import { enEspanol, frase, type Frase } from "../regional/frases.ts";
import { esFechaISOValida, sumarDias } from "../fecha.ts";
import { formatearMonto } from "../finanzas/formato.ts";
import { nombreParaSaludar } from "../erp/saludo.ts";

// ---------------------------------------------------------------------- entradas

export type ContactoEntrada = {
  id: string;
  nombre: string;
  tipo?: string | null;
  estado_relacion?: string | null;
  proxima_interaccion_en?: string | null;
  creado_en?: string | null;
  activo?: boolean;
};

export type OportunidadEntrada = {
  id: string;
  contacto_id: string | null;
  titulo: string;
  monto: number;
  moneda: string;
  etapa: string;
  cierre_estimado?: string | null;
  proxima_accion_en?: string | null;
  actualizado_en?: string | null;
  creado_en?: string | null;
};

export type ActividadEntrada = {
  contacto_id: string | null;
  oportunidad_id?: string | null;
  tipo: string;
  fecha: string;
  hecha: boolean;
  detalle?: string | null;
};

export type MensajeEntrada = {
  contacto_id: string | null;
  direccion: "entrante" | "saliente";
  estado: string;
  ocurrio_en: string;
};

export type EstadoGuardado = { clave: string; estado: "hecho" | "pospuesto" | "descartado"; hasta: string | null };

/** Una venta a crédito vencida, tal como ya la calcula `lib/erp/cartera.ts::vencidos`. */
export type DocumentoCobroEntrada = {
  contacto_id: string | null;
  contacto_nombre: string | null;
  contacto_tipo?: string | null;
  /** Lo que falta cobrar de ESE documento, no el total: ya neto de pagos parciales. */
  saldo: number;
  moneda: string;
  /** Días desde el vencimiento. Siempre positivo: solo entran los ya vencidos. */
  dias_atraso: number;
};

export type EntradaSeguimientos = {
  /** AAAA-MM-DD, hora de Paraguay. */
  hoy: string;
  contactos: ContactoEntrada[];
  /** Solo las abiertas (ni ganadas ni perdidas). */
  oportunidades: OportunidadEntrada[];
  actividades: ActividadEntrada[];
  mensajes: MensajeEntrada[];
  estados: EstadoGuardado[];
  /** Los clientes a quienes se les puede escribir AHORA por el canal de la empresa. */
  puedenRecibir: Set<string>;
  /** Ventas a crédito vencidas. Vacío si no hay ERP, o si no se pudieron leer. */
  documentosCobro?: DocumentoCobroEntrada[];
};

export type TipoSeguimiento =
  | "vencido"
  | "vence_hoy"
  | "sin_respuesta"
  | "estancada"
  | "lead_sin_contactar"
  | "cierre_proximo"
  | "cobro_atrasado";

export type Seguimiento = {
  /** Estable mientras el motivo sea el mismo: es lo que se recuerda al marcarlo hecho o posponerlo. */
  clave: string;
  tipo: TipoSeguimiento;
  /** 1 = hoy y con plata en juego; 2 = importante; 3 = para no olvidar. */
  prioridad: 1 | 2 | 3;
  contacto_id: string | null;
  contacto_nombre: string;
  oportunidad_id: string | null;
  /** Lo que pasó, en una frase. */
  texto: string;
  /** Qué conviene hacer, en una frase. */
  recomendacion: string;
  /** Las dos anteriores, para escribirlas en el idioma de la persona. */
  frases: { texto: Frase; recomendacion: Frase };
  accion: "escribir" | "llamar" | "revisar";
  /** ¿Se le puede mandar un WhatsApp ahora mismo desde EOS? */
  puede_escribir: boolean;
  /** Un mensaje listo para revisar y mandar. Solo si la acción es escribir. */
  borrador: string | null;
  dias: number;
  monto: { valor: number; moneda: string } | null;
};

// ----------------------------------------------------------------------- umbrales

/** Días sin respuesta a un mensaje nuestro para avisar. Tres: menos es insistir. */
export const DIAS_SIN_RESPUESTA = 3;
/** Días sin ninguna novedad para llamar estancada a una oportunidad. Igual que el aviso del panel. */
export const DIAS_ESTANCADA = 14;
/** Días sin contestarle a un prospecto para avisar. Uno: un lead que espera se enfría rápido. */
export const DIAS_LEAD = 1;
/** Con cuántos días de anticipación se avisa de un cierre estimado. */
export const DIAS_CIERRE = 7;
/** Cuántos avisos se devuelven: una lista de cuarenta no se lee. */
export const MAX_SEGUIMIENTOS = 20;

const ENVIADO = new Set(["en_cola", "enviado", "entregado", "leido"]);
const ETAPAS_CON_PROPUESTA = new Set(["propuesta", "negociacion"]);
const CONTACTOS_NUESTROS = new Set(["llamada", "reunion", "correo", "whatsapp"]);

function dias(desde: string, hasta: string): number {
  const a = Date.parse(`${desde.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${hasta.slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : 0;
}

const fechaOk = (v: string | null | undefined): v is string => typeof v === "string" && esFechaISOValida(v.slice(0, 10));

// ---------------------------------------------------------------------- el borrador

/** Un mensaje razonable para arrancar: la persona lo revisa antes de mandarlo. */
function borradorPara(
  tipo: TipoSeguimiento,
  /** Ya elegido con `nombreParaSaludar`; vacío si no se sabe. */
  nombre: string,
  oportunidad: OportunidadEntrada | null,
  monto: Seguimiento["monto"] = null,
): string {
  const hola = nombre ? `Hola ${nombre}` : "Hola";

  switch (tipo) {
    case "sin_respuesta":
      return oportunidad && ETAPAS_CON_PROPUESTA.has(oportunidad.etapa)
        ? `${hola}, ¿pudiste ver la propuesta que te pasé? Quedo atento a cualquier duda.`
        : `${hola}, ¿pudiste ver mi mensaje? Quedo atento.`;
    case "lead_sin_contactar":
      return `${hola}, gracias por escribirnos. ¿En qué te puedo ayudar?`;
    case "cierre_proximo":
      return `${hola}, ¿cómo venís con lo que hablamos? Quería saber si podemos avanzar esta semana.`;
    case "cobro_atrasado":
      return monto
        ? `${hola}, te escribo por el pago pendiente de ${formatearMonto(monto.valor, monto.moneda)}. ¿Podemos coordinar cuándo lo regularizamos?`
        : `${hola}, te escribo por un pago pendiente. ¿Podemos coordinar cuándo lo regularizamos?`;
    default:
      return `${hola}, ¿cómo estás? Te escribo para retomar lo que veníamos hablando.`;
  }
}

// ------------------------------------------------------------------------ el motor

export function calcularSeguimientos(e: EntradaSeguimientos): Seguimiento[] {
  const contactos = new Map(e.contactos.filter((c) => c.activo !== false).map((c) => [c.id, c]));
  const abiertas = e.oportunidades.filter((o) => o.etapa !== "ganada" && o.etapa !== "perdida");

  const opDe = (contactoId: string) =>
    // La más avanzada y de más monto: es la que más importa nombrar.
    abiertas
      .filter((o) => o.contacto_id === contactoId)
      .sort((a, b) => Number(ETAPAS_CON_PROPUESTA.has(b.etapa)) - Number(ETAPAS_CON_PROPUESTA.has(a.etapa)) || b.monto - a.monto)[0] ?? null;

  const candidatos: Seguimiento[] = [];

  const saludoDe = (id: string | null) => {
    const c = id ? contactos.get(id) : undefined;
    return nombreParaSaludar(c?.nombre, c?.tipo);
  };

  const agregar = (
    s: Omit<Seguimiento, "puede_escribir" | "borrador" | "texto" | "recomendacion"> & {
      op: OportunidadEntrada | null;
      /** Con qué nombre se lo saluda en el borrador. */
      saludo?: string;
    },
  ) => {
    const { op, saludo = saludoDe(s.contacto_id), ...resto } = s;
    const puede = s.contacto_id !== null && e.puedenRecibir.has(s.contacto_id);
    candidatos.push({
      ...resto,
      texto: enEspanol(s.frases.texto),
      recomendacion: enEspanol(s.frases.recomendacion),
      puede_escribir: puede,
      borrador: s.accion === "escribir" ? borradorPara(s.tipo, saludo, op, s.monto) : null,
    });
  };

  // ---- 1. Lo que la persona misma se puso: vencido o de hoy.
  type Compromiso = { fecha: string; contactoId: string | null; opId: string | null };
  const compromisos: Compromiso[] = [];

  for (const c of contactos.values()) {
    if (fechaOk(c.proxima_interaccion_en)) compromisos.push({ fecha: c.proxima_interaccion_en, contactoId: c.id, opId: null });
  }
  for (const o of abiertas) {
    if (fechaOk(o.proxima_accion_en)) compromisos.push({ fecha: o.proxima_accion_en, contactoId: o.contacto_id, opId: o.id });
  }
  for (const a of e.actividades) {
    if (a.tipo === "tarea" && !a.hecha && fechaOk(a.fecha)) compromisos.push({ fecha: a.fecha, contactoId: a.contacto_id, opId: a.oportunidad_id ?? null });
  }

  for (const c of compromisos) {
    if (!c.contactoId || !contactos.has(c.contactoId) || c.fecha > e.hoy) continue;

    const contacto = contactos.get(c.contactoId)!;
    const op = opDe(contacto.id);
    const atraso = dias(c.fecha, e.hoy);
    const conPlata = op !== null && op.monto > 0;

    agregar({
      clave: `${atraso === 0 ? "vence_hoy" : "vencido"}:${contacto.id}:${c.fecha}`,
      tipo: atraso === 0 ? "vence_hoy" : "vencido",
      prioridad: atraso === 0 || conPlata ? 1 : 2,
      contacto_id: contacto.id,
      contacto_nombre: contacto.nombre,
      oportunidad_id: op?.id ?? c.opId,
      frases: {
        texto: atraso === 0
            ? frase("seguimientos.vence_hoy", { nombre: contacto.nombre })
            : frase("seguimientos.vencido", { nombre: contacto.nombre, dias: atraso }),
        recomendacion: frase("seguimientos.vencido_consejo"),
      },
      accion: "escribir",
      dias: atraso,
      monto: op ? { valor: op.monto, moneda: op.moneda } : null,
      op,
    });
  }

  // ---- 2. Le escribimos y no contestó.
  for (const c of contactos.values()) {
    const suyos = e.mensajes.filter((m) => m.contacto_id === c.id);
    const ultimoSaliente = suyos
      .filter((m) => m.direccion === "saliente" && ENVIADO.has(m.estado))
      .map((m) => m.ocurrio_en)
      .sort()
      .pop();
    if (!ultimoSaliente) continue;

    // Si contestó DESPUÉS de nuestro último mensaje, no está sin respuesta.
    const contesto = suyos.some((m) => m.direccion === "entrante" && Date.parse(m.ocurrio_en) > Date.parse(ultimoSaliente));
    if (contesto) continue;

    const espera = dias(ultimoSaliente, e.hoy);
    if (espera < DIAS_SIN_RESPUESTA) continue;

    const op = opDe(c.id);
    const propuesta = op !== null && ETAPAS_CON_PROPUESTA.has(op.etapa);

    agregar({
      clave: `sin_respuesta:${c.id}:${ultimoSaliente.slice(0, 10)}`,
      tipo: "sin_respuesta",
      prioridad: propuesta ? 1 : 2,
      contacto_id: c.id,
      contacto_nombre: c.nombre,
      oportunidad_id: op?.id ?? null,
      frases: {
        texto: propuesta && op.monto > 0
          ? frase("seguimientos.sin_respuesta_propuesta_monto", {
              nombre: c.nombre,
              dias: espera,
              monto: { monto: op.monto, moneda: op.moneda },
            })
          : frase(propuesta ? "seguimientos.sin_respuesta_propuesta" : "seguimientos.sin_respuesta", {
              nombre: c.nombre,
              dias: espera,
            }),
        recomendacion: frase("seguimientos.sin_respuesta_consejo"),
      },
      accion: "escribir",
      dias: espera,
      monto: op ? { valor: op.monto, moneda: op.moneda } : null,
      op,
    });
  }

  // ---- 3. Una oportunidad estancada.
  for (const o of abiertas) {
    if (!o.contacto_id || !contactos.has(o.contacto_id)) continue;

    const c = contactos.get(o.contacto_id)!;
    const marcas = [
      o.actualizado_en,
      o.creado_en,
      ...e.actividades.filter((a) => a.contacto_id === c.id && a.hecha).map((a) => a.fecha),
      ...e.mensajes.filter((m) => m.contacto_id === c.id).map((m) => m.ocurrio_en),
    ].filter((m): m is string => typeof m === "string" && Number.isFinite(Date.parse(m)));

    if (marcas.length === 0) continue;

    const ultima = marcas.sort().pop()!;
    const quieta = dias(ultima, e.hoy);
    if (quieta < DIAS_ESTANCADA) continue;

    agregar({
      clave: `estancada:${o.id}:${ultima.slice(0, 10)}`,
      tipo: "estancada",
      prioridad: o.monto > 0 ? 2 : 3,
      contacto_id: c.id,
      contacto_nombre: c.nombre,
      oportunidad_id: o.id,
      frases: {
        texto: o.monto > 0
            ? frase("seguimientos.estancada_monto", {
                titulo: o.titulo,
                monto: { monto: o.monto, moneda: o.moneda },
                dias: quieta,
              })
            : frase("seguimientos.estancada", { titulo: o.titulo, dias: quieta }),
        recomendacion: frase("seguimientos.estancada_consejo"),
      },
      accion: "escribir",
      dias: quieta,
      monto: { valor: o.monto, moneda: o.moneda },
      op: o,
    });
  }

  // ---- 4. Un lead al que nadie le contestó.
  for (const c of contactos.values()) {
    const suyos = e.mensajes.filter((m) => m.contacto_id === c.id);
    const entrantes = suyos.filter((m) => m.direccion === "entrante").map((m) => m.ocurrio_en).sort();
    const ultimoEntrante = entrantes.pop();
    const hayRespuestaNuestra = suyos.some((m) => m.direccion === "saliente" && ENVIADO.has(m.estado));
    const gestionado = e.actividades.some((a) => a.contacto_id === c.id && a.hecha && CONTACTOS_NUESTROS.has(a.tipo) && a.tipo !== "whatsapp");

    let espera: number | null = null;
    let desde: string | null = null;

    if (ultimoEntrante && !suyos.some((m) => m.direccion === "saliente" && ENVIADO.has(m.estado) && Date.parse(m.ocurrio_en) > Date.parse(ultimoEntrante)) && !gestionado) {
      // Escribió y nadie le contestó.
      espera = dias(ultimoEntrante, e.hoy);
      desde = ultimoEntrante.slice(0, 10);
    } else if (c.estado_relacion === "prospecto" && c.creado_en && !hayRespuestaNuestra && !gestionado) {
      // Un prospecto cargado y al que nunca se le habló.
      espera = dias(c.creado_en, e.hoy);
      desde = c.creado_en.slice(0, 10);
    }

    if (espera === null || desde === null || espera < DIAS_LEAD) continue;

    const op = opDe(c.id);
    agregar({
      clave: `lead:${c.id}:${desde}`,
      tipo: "lead_sin_contactar",
      prioridad: espera >= 2 ? 1 : 2,
      contacto_id: c.id,
      contacto_nombre: c.nombre,
      oportunidad_id: op?.id ?? null,
      frases: {
        texto: frase(ultimoEntrante ? "seguimientos.escribio" : "seguimientos.prospecto", { nombre: c.nombre, dias: espera }),
        recomendacion: frase("seguimientos.lead_consejo"),
      },
      accion: "escribir",
      dias: espera,
      monto: op ? { valor: op.monto, moneda: op.moneda } : null,
      op,
    });
  }

  // ---- 5. Un cierre estimado que se acerca o ya pasó.
  const limite = sumarDias(e.hoy, DIAS_CIERRE);
  const porMonto = [...abiertas].filter((o) => o.monto > 0).sort((a, b) => b.monto - a.monto);
  const top = new Set(porMonto.slice(0, 3).map((o) => o.id));

  for (const o of abiertas) {
    if (!fechaOk(o.cierre_estimado) || o.cierre_estimado > limite) continue;
    const c = o.contacto_id ? contactos.get(o.contacto_id) : undefined;
    const faltan = dias(e.hoy, o.cierre_estimado);

    agregar({
      clave: `cierre:${o.id}:${o.cierre_estimado}`,
      tipo: "cierre_proximo",
      prioridad: top.has(o.id) ? 1 : 3,
      contacto_id: c?.id ?? null,
      contacto_nombre: c?.nombre ?? "",
      oportunidad_id: o.id,
      frases: {
        texto: frase("seguimientos.cierre", {
          titulo: o.titulo,
          con_monto: o.monto > 0 ? "si" : "no",
          monto: { monto: o.monto, moneda: o.moneda },
          cuando: faltan < 0 ? "paso" : faltan === 0 ? "hoy" : "falta",
          fecha: { dia: o.cierre_estimado },
          dias: Math.abs(faltan),
        }),
        recomendacion: frase(faltan < 0 ? "seguimientos.cierre_pasado_consejo" : "seguimientos.cierre_consejo"),
      },
      accion: c ? "escribir" : "revisar",
      dias: Math.abs(faltan),
      monto: { valor: o.monto, moneda: o.moneda },
      op: o,
    });
  }

  // ---- 6. Cobros atrasados: lo que el cliente debe y ya venció.
  type GrupoCobro = { contactoId: string; contactoNombre: string; saludo: string; moneda: string; total: number; cantidad: number; diasMax: number };
  const porContactoMoneda = new Map<string, GrupoCobro>();

  for (const d of e.documentosCobro ?? []) {
    if (!d.contacto_id || d.saldo <= 0) continue;
    const clave = `${d.contacto_id}:${d.moneda}`;
    const previo = porContactoMoneda.get(clave);
    if (previo) {
      previo.total += d.saldo;
      previo.cantidad += 1;
      previo.diasMax = Math.max(previo.diasMax, d.dias_atraso);
    } else {
      porContactoMoneda.set(clave, {
        contactoId: d.contacto_id,
        contactoNombre: d.contacto_nombre?.trim() || "Un cliente",
        saludo: nombreParaSaludar(d.contacto_nombre, d.contacto_tipo),
        moneda: d.moneda,
        total: d.saldo,
        cantidad: 1,
        diasMax: d.dias_atraso,
      });
    }
  }

  for (const g of [...porContactoMoneda.values()].sort(
    (a, b) => a.contactoId.localeCompare(b.contactoId) || a.moneda.localeCompare(b.moneda),
  )) {
    const op = opDe(g.contactoId);

    agregar({
      clave: `cobro_atrasado:${g.contactoId}:${g.moneda}:${g.diasMax}`,
      tipo: "cobro_atrasado",
      // Plata ya vencida siempre pesa: a los 30 días es tan urgente como
      // cualquier otro aviso de prioridad 1 (el mismo corte que usa el aviso
      // de riesgo del negocio, `lib/erp/riesgos-negocio.ts::DIAS_DEMORA`).
      prioridad: g.diasMax >= 30 ? 1 : 2,
      contacto_id: g.contactoId,
      contacto_nombre: g.contactoNombre,
      saludo: g.saludo,
      oportunidad_id: op?.id ?? null,
      frases: {
        texto: frase(g.cantidad === 1 ? "seguimientos.cobro" : "seguimientos.cobros", {
          nombre: g.contactoNombre,
          monto: { monto: g.total, moneda: g.moneda },
          cantidad: String(g.cantidad),
          dias: g.diasMax,
        }),
        recomendacion: frase("seguimientos.cobro_consejo"),
      },
      accion: "escribir",
      dias: g.diasMax,
      monto: { valor: g.total, moneda: g.moneda },
      op,
    });
  }

  // ---- Lo que la persona ya resolvió, pospuso o descartó.
  const estados = new Map(e.estados.map((s) => [s.clave, s]));
  const visibles = candidatos.filter((s) => {
    const g = estados.get(s.clave);
    if (!g) return true;
    if (g.estado === "pospuesto") return !g.hasta || g.hasta <= e.hoy;
    return false; // hecho o descartado
  });

  // ---- UN aviso por cliente: el más urgente. Los cierres (por oportunidad) van aparte.
  const orden = (a: Seguimiento, b: Seguimiento) =>
    a.prioridad - b.prioridad || (b.monto?.valor ?? 0) - (a.monto?.valor ?? 0) || b.dias - a.dias || a.clave.localeCompare(b.clave);

  const mejorPorCliente = new Map<string, Seguimiento>();
  const sinCliente: Seguimiento[] = [];

  for (const s of visibles.sort(orden)) {
    if (s.tipo === "cierre_proximo" || !s.contacto_id) {
      sinCliente.push(s);
      continue;
    }
    if (!mejorPorCliente.has(s.contacto_id)) mejorPorCliente.set(s.contacto_id, s);
  }

  // Un cierre de un cliente que YA tiene otro aviso más urgente no se repite: el cliente ya está en la lista.
  const yaEnLista = new Set(mejorPorCliente.keys());
  const cierres = sinCliente.filter((s) => !s.contacto_id || !yaEnLista.has(s.contacto_id));

  return [...mejorPorCliente.values(), ...cierres].sort(orden).slice(0, MAX_SEGUIMIENTOS);
}

/** El titular de la lista: una línea, para la pantalla y para el chat. */
export function titularDeSeguimientos(s: Seguimiento[]): Frase {
  return frase("seguimientos.titular", {
    total: s.length,
    urgentes: s.filter((x) => x.prioridad === 1).length,
  });
}
