import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { cupoDelSistema, type Cupo } from "../agentes/sistema.ts";
import { hoyEnParaguay, ZONA_PARAGUAY } from "../fecha.ts";
import { escaparHtml, envolverEmailDeMarca, primerNombre } from "./marca.ts";
import { urlDeBaja } from "./motivacionales.ts";

/**
 * El aviso de fin de la prueba de un mes (v264), por correo.
 *
 * Cada cuenta nueva recibe 30 días de Full y, al vencer, pasa sola al plan
 * Gratis. Sin este aviso nadie se enteraba: ni antes, para elegir un plan a
 * tiempo, ni después, para entender por qué EOS hace menos.
 *
 *   faltan3  la prueba termina en los próximos 3 días (o más tarde hoy).
 *   termino  ya terminó, hoy o hace pocos días.
 *
 * Reglas:
 *  - El botón lleva a /planes EN LA WEB, donde se paga con Polar. Este correo
 *    es la vía permitida para contarlo: Apple deja comunicarse con los usuarios
 *    FUERA de la app sobre otras formas de pago, y prohíbe hacerlo DENTRO
 *    (App Review 3.1.1 y 3.1.3). Nada de esto se muestra en la app.
 *  - No se manda a quien ya tiene algo vigente que no es la prueba (pago por la
 *    web, por la App Store o por transferencia; cortesía; interno). Al pagar
 *    durante la prueba, `eos_activar_modulo` cambia el origen a `pago`, así
 *    que esa cuenta tampoco aparece.
 *  - Nunca se dice el tope de uso de ningún plan ni que algún plan no lo tenga.
 *  - Solo cuentas reales. Misma baja de un clic que los motivacionales.
 *  - Se reclama antes de mandar (v272): nunca dos veces el mismo.
 */

export type PasoFinDePrueba = "faltan3" | "termino";

const TABLA = "eos_correos_fin_de_prueba_v272";
export const RESPONDER_A = "soporte@transtech.com.py";
/** Días antes del fin en que sale el primer aviso. */
const DIAS_ANTES = 3;
/** Hasta cuántos días después del fin se sigue intentando el segundo, si el cron falló. */
const DIAS_DESPUES = 4;
const DIA_MS = 86_400_000;

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / DIA_MS);
}

/**
 * El aviso que le toca hoy a una cuenta cuya prueba vence en `fin`, o null.
 * Si el cron se perdió el primero y la prueba ya terminó, va directo el segundo:
 * avisar "faltan 3 días" de algo que ya pasó confunde.
 */
export function pasoDeLaPrueba(fin: Date, ahora: Date, yaRecibidos: ReadonlySet<PasoFinDePrueba>): PasoFinDePrueba | null {
  if (yaRecibidos.has("termino")) return null;
  const restantes = diasEntre(hoyEnParaguay(ahora), hoyEnParaguay(fin));

  if (fin.getTime() <= ahora.getTime()) {
    return restantes >= -DIAS_DESPUES ? "termino" : null;
  }
  if (restantes <= DIAS_ANTES && !yaRecibidos.has("faltan3")) return "faltan3";
  return null;
}

const FECHA_LARGA = new Intl.DateTimeFormat("es-PY", { day: "numeric", month: "long", timeZone: ZONA_PARAGUAY });

/** "hoy", "mañana" o "el 3 de diciembre", según la fecha de Paraguay. */
export function cuandoTermina(fin: Date, ahora: Date): string {
  const restantes = diasEntre(hoyEnParaguay(ahora), hoyEnParaguay(fin));
  if (restantes <= 0) return "hoy";
  if (restantes === 1) return "mañana";
  return `el ${FECHA_LARGA.format(fin)}`;
}

export function redactarFinDePrueba(
  paso: PasoFinDePrueba,
  datos: { nombre: string | null; fin: Date; ahora: Date },
  urls: { planes: string; baja: string },
): { asunto: string; html: string; texto: string } {
  const nombre = primerNombre(datos.nombre);
  const saludo = nombre ? `Hola ${nombre},` : "Hola,";

  let asunto: string;
  let titulo: string;
  let parrafos: string[];
  let ctaTexto: string;

  if (paso === "faltan3") {
    const cuando = cuandoTermina(datos.fin, datos.ahora);
    asunto = `Tu mes de prueba de EOS termina ${cuando}`;
    titulo = `Tu prueba termina ${cuando}`;
    parrafos = [
      saludo,
      `Tu mes de prueba de EOS Full termina ${cuando}.`,
      "Si querés seguir con todo lo que usaste este mes, elegí tu plan antes de esa fecha. Se paga con tarjeta, Apple Pay o Google Pay, y se cancela cuando quieras.",
      "Si no hacés nada, no te cobramos nada: tu cuenta pasa sola al plan Gratis y todo lo que anotaste queda guardado.",
      "¿Dudas sobre qué plan te conviene? Respondé este correo. Lo lee una persona.",
    ];
    ctaTexto = "Ver los planes";
  } else {
    asunto = "Terminó tu mes de prueba de EOS";
    titulo = "Terminó tu mes de prueba";
    parrafos = [
      saludo,
      "Tu mes de prueba de EOS Full terminó y tu cuenta pasó al plan Gratis. No te cobramos nada.",
      "Todo lo que anotaste sigue guardado. Si querés volver a tener las funciones de este mes, elegí un plan y se activan apenas se acredita el pago.",
      "¿Te faltó algo para decidirte? Respondé este correo con una línea. Lo lee una persona.",
    ];
    ctaTexto = "Elegir mi plan";
  }

  const html = envolverEmailDeMarca({
    titulo,
    parrafos: parrafos.map(escaparHtml),
    ctaTexto,
    ctaUrl: urls.planes,
    pieHtml: `<p style="margin:24px 0 0;color:#94a3b8;line-height:1.6;font-size:12px;">Te escribimos porque tu cuenta de EOS tiene un mes de prueba. Si no querés recibir estos correos, <a href="${urls.baja}" style="color:#94a3b8;">darte de baja</a> lleva un clic.</p>`,
  });

  const texto = [...parrafos.flatMap((p) => [p, ""]), `${ctaTexto}: ${urls.planes}`, "", `Darte de baja: ${urls.baja}`].join("\n");

  return { asunto, html, texto };
}

export type CorreoFinDePrueba = { para: string; asunto: string; html: string; texto: string; urlBaja: string; replyTo: string };
/** `sinCupo`: el tope semanal compartido con los agentes dijo que no (v268); se reintenta mañana dentro de la ventana. */
export type ResumenFinDePrueba = { enviados: number; fallidos: number; sinCupo: number; porPaso: Record<PasoFinDePrueba, number> };

type FilaModulo = { usuario_id: string; origen: string; estado: string; vencimiento: string | null };

/** Idempotente: se llama todos los días desde el cron del briefing. */
export async function enviarFinDePrueba(
  admin: ClienteSinTipos,
  opciones: {
    appUrl: string;
    secreto: string;
    enviar: (correo: CorreoFinDePrueba) => Promise<void>;
    ahora?: Date;
    /** El tope compartido con los agentes (v268). */
    cupo?: Cupo;
  },
): Promise<ResumenFinDePrueba> {
  const { appUrl, secreto, enviar, ahora = new Date() } = opciones;
  const cupo = opciones.cupo ?? cupoDelSistema(admin);
  const resumen: ResumenFinDePrueba = { enviados: 0, fallidos: 0, sinCupo: 0, porPaso: { faltan3: 0, termino: 0 } };

  // Pruebas que vencen dentro de la ventana (con un día de margen a cada lado).
  const desde = new Date(ahora.getTime() - (DIAS_DESPUES + 1) * DIA_MS).toISOString();
  const hasta = new Date(ahora.getTime() + (DIAS_ANTES + 1) * DIA_MS).toISOString();
  const { data: pruebas, error } = await admin
    .from("eos_usuario_modulos")
    .select("usuario_id,vencimiento")
    .eq("origen", "prueba")
    .gte("vencimiento", desde)
    .lte("vencimiento", hasta)
    .limit(5000);
  if (error) throw new Error(`No se pudieron leer las pruebas: ${error.message ?? "desconocido"}`);

  // La prueba de una cuenta termina cuando vence su último módulo de prueba.
  const finDe = new Map<string, Date>();
  for (const p of (pruebas ?? []) as { usuario_id: string; vencimiento: string }[]) {
    const fin = new Date(p.vencimiento);
    const actual = finDe.get(p.usuario_id);
    if (!actual || fin > actual) finDe.set(p.usuario_id, fin);
  }
  if (finDe.size === 0) return resumen;
  const ids = [...finDe.keys()];

  const [modulos, usuarios, tipos, bajas, recibidos] = await Promise.all([
    admin.from("eos_usuario_modulos").select("usuario_id,origen,estado,vencimiento").in("usuario_id", ids).neq("origen", "prueba").limit(20000),
    admin.from("usuarios").select("id,nombre,email").in("id", ids),
    admin.from("eos_cuentas_v172").select("usuario_id,tipo").in("usuario_id", ids),
    admin.from("eos_followup_preferences").select("usuario_id").in("usuario_id", ids).eq("correos_motivacionales", false),
    admin.from(TABLA).select("usuario_id,paso").in("usuario_id", ids),
  ]);
  // Sin saber quién pagó, quién se dio de baja o qué recibió, no se manda a nadie.
  const falla = modulos.error ?? usuarios.error ?? tipos.error ?? bajas.error ?? recibidos.error;
  if (falla) throw new Error(`No se pudo leer el estado de los envíos: ${falla.message ?? "desconocido"}`);

  // Algo vigente que no es la prueba: ya pagó (o es cortesía/interno). No se le escribe.
  const conOtroAcceso = new Set(
    ((modulos.data ?? []) as FilaModulo[])
      .filter((m) => m.estado === "activo" && (m.vencimiento === null || new Date(m.vencimiento) > ahora))
      .map((m) => m.usuario_id),
  );
  const reales = new Set(((tipos.data ?? []) as { usuario_id: string; tipo: string }[]).filter((t) => t.tipo === "real").map((t) => t.usuario_id));
  const deBaja = new Set(((bajas.data ?? []) as { usuario_id: string }[]).map((b) => b.usuario_id));
  const yaRecibio = new Map<string, Set<PasoFinDePrueba>>();
  for (const r of (recibidos.data ?? []) as { usuario_id: string; paso: PasoFinDePrueba }[]) {
    if (!yaRecibio.has(r.usuario_id)) yaRecibio.set(r.usuario_id, new Set());
    yaRecibio.get(r.usuario_id)!.add(r.paso);
  }

  for (const u of (usuarios.data ?? []) as { id: string; nombre: string | null; email: string | null }[]) {
    if (!u.email || !reales.has(u.id) || deBaja.has(u.id) || conOtroAcceso.has(u.id)) continue;
    const fin = finDe.get(u.id);
    if (!fin) continue;

    const paso = pasoDeLaPrueba(fin, ahora, yaRecibio.get(u.id) ?? new Set());
    if (!paso) continue;

    // Reclamo: si otra corrida ya lo tomó (23505), no se manda.
    const { error: errReclamo } = await admin.from(TABLA).insert({ usuario_id: u.id, paso });
    if (errReclamo) {
      if ((errReclamo as { code?: string }).code !== "23505") console.error("Fin de prueba: no se pudo reclamar:", errReclamo);
      continue;
    }

    const mensajeId = await cupo.pedir({ usuarioId: u.id, canal: "email", plantilla: `correo/fin-de-prueba/${paso}` });
    if (!mensajeId) {
      resumen.sinCupo += 1;
      await admin.from(TABLA).delete().eq("usuario_id", u.id).eq("paso", paso);
      continue;
    }

    const urlBaja = urlDeBaja(appUrl, u.id, secreto);
    const { asunto, html, texto } = redactarFinDePrueba(paso, { nombre: u.nombre, fin, ahora }, { planes: `${appUrl}/planes`, baja: urlBaja });

    try {
      await enviar({ para: u.email, asunto, html, texto, urlBaja, replyTo: RESPONDER_A });
      await cupo.entregado(mensajeId, true);
      resumen.enviados += 1;
      resumen.porPaso[paso] += 1;
    } catch (e) {
      await cupo.entregado(mensajeId, false, e instanceof Error ? e.message : String(e));
      resumen.fallidos += 1;
      console.error(`Fin de prueba: falló el envío (${paso}) a ${u.id}:`, e instanceof Error ? e.message : e);
      await admin.from(TABLA).delete().eq("usuario_id", u.id).eq("paso", paso);
    }
  }

  return resumen;
}
