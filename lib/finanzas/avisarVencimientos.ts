import { hoyEnParaguay } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { entregarAviso, type EnviarCorreo } from "./avisarRiesgos.ts";
import { formatearMonto } from "./formato.ts";
import { leerVencimientos, type Ambito, type Vencimiento } from "./vencimientos.ts";

/**
 * Avisar lo que vence: a 7 días, a 72 horas y el mismo día.
 *
 * Está en todos los planes, también en el Gratis (decisión del dueño,
 * 23/12/2026): por eso no pregunta por el módulo `alertas`. Lo del negocio sí
 * pide el ERP, que es de donde salen esos datos.
 *
 * Todo lo del día va en UN aviso por persona, y cada vencimiento se avisa una
 * sola vez por etapa. No cuenta para el tope de dos avisos no pedidos (v217),
 * igual que la agenda: es lo que la persona misma cargó para que se lo
 * recuerden, y el de "vence hoy" no se puede dejar para mañana.
 */

const POR_PAGINA = 1000;
const MAX_NOMBRES = 3;

export type ResumenVencimientos = {
  evaluados: number;
  avisados: number;
  sin_nada: number;
  ya_avisados: number;
  sin_canal: number;
  con_error: number;
};

/** Lo que se ve en el teléfono bloqueado: qué vence y cuándo, sin montos. */
export function redactarVencimientos(lista: Vencimiento[]): string {
  const grupos = new Map<number, Vencimiento[]>();
  for (const v of lista) grupos.set(v.dias, [...(grupos.get(v.dias) ?? []), v]);

  return [...grupos]
    .sort(([a], [b]) => a - b)
    .map(([dias, vs]) => {
      const cuando = dias === 0 ? "Hoy" : dias === 1 ? "Mañana" : `En ${dias} días`;
      const nombres = vs.slice(0, MAX_NOMBRES).map((v) => v.descripcion + (v.ambito === "negocio" ? " (negocio)" : ""));
      const resto = vs.length - nombres.length;
      const quienes = resto > 0 ? `${nombres.join(", ")} y ${resto} más` : nombres.join(", ");
      return `${cuando} ${vs.length === 1 ? "vence" : "vencen"}: ${quienes}.`;
    })
    .join(" ");
}

/** Solo en el correo: cada pago con su fecha y su monto. */
export function detalleDeVencimientos(lista: Vencimiento[]): string {
  const lineas = lista.map((v) => {
    const [, mes, dia] = v.vence_el.split("-");
    const monto = v.monto === null ? "" : `, ${v.monto_es_piso ? "al menos " : ""}${formatearMonto(v.monto, v.moneda)}`;
    return `• ${dia}/${mes}: ${v.descripcion}${v.ambito === "negocio" ? " (negocio)" : ""}${monto}`;
  });
  return `${lineas.join("\n")}\n\nSi ya lo pagaste, no tenés que hacer nada.`;
}

type Opciones = {
  hoy?: string;
  enviarCorreo?: EnviarCorreo;
  // Se inyectan en las pruebas; en producción son los reales.
  leer?: typeof leerVencimientos;
  candidatos?: (admin: ClienteSinTipos) => Promise<Map<string, Set<Ambito>>>;
  entregar?: (admin: ClienteSinTipos, usuarioId: string, texto: string, detalle: string) => Promise<boolean>;
};

export async function avisarVencimientos(admin: ClienteSinTipos, opciones: Opciones = {}): Promise<ResumenVencimientos> {
  const hoy = opciones.hoy ?? hoyEnParaguay();
  const leer = opciones.leer ?? leerVencimientos;
  const entregar =
    opciones.entregar ??
    ((a, uid, texto, detalle) => entregarAviso(a, uid, texto, opciones.enviarCorreo, undefined, hoy, detalle));

  const resumen: ResumenVencimientos = {
    evaluados: 0,
    avisados: 0,
    sin_nada: 0,
    ya_avisados: 0,
    sin_canal: 0,
    con_error: 0,
  };

  for (const [uid, ambitos] of await (opciones.candidatos ?? leerCandidatos)(admin)) {
    resumen.evaluados += 1;

    try {
      const lista: Vencimiento[] = [];
      for (const ambito of ambitos) {
        if (ambito === "negocio") {
          const { data } = await admin.rpc("eos_tiene_modulo", { p_usuario_id: uid, p_modulo: "erp" });
          if (data !== true) continue;
        }
        lista.push(...(await leer(admin, uid, ambito, hoy)));
      }

      if (lista.length === 0) {
        resumen.sin_nada += 1;
        continue;
      }

      /*
       * Se reclama cada (vencimiento, etapa) ANTES de mandar. La clave primaria
       * decide: lo que ya estaba no vuelve en `data`, así que dos corridas del
       * mismo día no avisan dos veces.
       */
      const { data, error } = await admin
        .from("eos_vencimientos_avisos_v280")
        .upsert(
          lista.map((v) => ({ usuario_id: uid, clave: v.clave.slice(0, 300), etapa: v.etapa })),
          { onConflict: "usuario_id,clave,etapa", ignoreDuplicates: true },
        )
        .select("clave,etapa");
      if (error) throw error;

      const reclamados = (data ?? []) as { clave: string; etapa: string }[];
      const nuevos = lista.filter((v) => reclamados.some((r) => r.clave === v.clave.slice(0, 300) && r.etapa === v.etapa));

      if (nuevos.length === 0) {
        resumen.ya_avisados += 1;
        continue;
      }

      let entregado = false;
      try {
        entregado = await entregar(admin, uid, redactarVencimientos(nuevos), detalleDeVencimientos(nuevos));
      } finally {
        // Sin dónde mandarlo, o si falló, se devuelve: el próximo intento lo vuelve a probar.
        if (!entregado) {
          for (const r of reclamados) {
            await admin
              .from("eos_vencimientos_avisos_v280")
              .delete()
              .eq("usuario_id", uid)
              .eq("clave", r.clave)
              .eq("etapa", r.etapa);
          }
        }
      }

      if (entregado) resumen.avisados += 1;
      else resumen.sin_canal += 1;
    } catch (error) {
      // Un usuario con datos raros no puede dejar sin aviso a los demás.
      console.error("Vencimientos: falló el aviso de un usuario:", error);
      resumen.con_error += 1;
    }
  }

  return resumen;
}

/** Quién tiene algo que pueda vencer, y en qué ámbito. Sin tope de cuentas: se lee por páginas. */
async function leerCandidatos(admin: ClienteSinTipos): Promise<Map<string, Set<Ambito>>> {
  const salida = new Map<string, Set<Ambito>>();

  for (const ambito of ["personal", "negocio"] as const) {
    const fuentes = [
      (d: number) =>
        admin
          .from("eos_finanzas_fijos")
          .select("usuario_id")
          .eq("ambito", ambito)
          .eq("tipo", "gasto")
          .eq("activo", true)
          .order("id")
          .range(d, d + POR_PAGINA - 1),
      (d: number) =>
        admin
          .from("eos_finanzas_deudas")
          .select("usuario_id")
          .eq("ambito", ambito)
          .neq("estado", "saldada")
          .order("id")
          .range(d, d + POR_PAGINA - 1),
      (d: number) =>
        admin
          .from("eos_finanzas_tarjetas")
          .select("usuario_id")
          .eq("ambito", ambito)
          .eq("activa", true)
          .order("id")
          .range(d, d + POR_PAGINA - 1),
    ];

    for (const pagina of fuentes) {
      for (let desde = 0; ; desde += POR_PAGINA) {
        const { data, error } = await pagina(desde);
        if (error) throw error;
        const filas = (data ?? []) as { usuario_id: string }[];
        for (const f of filas) salida.set(f.usuario_id, (salida.get(f.usuario_id) ?? new Set<Ambito>()).add(ambito));
        if (filas.length < POR_PAGINA) break;
      }
    }
  }

  return salida;
}
