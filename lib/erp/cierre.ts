import type { Libro } from "./libro-contador.ts";

/** Qué conviene resolver antes de mandarle el mes al contador. Puro. */

export type Pendiente = {
  tipo: "mes_en_curso" | "facturas_por_confirmar" | "compras_sin_comprobante" | "gastos_sin_compra";
  cantidad: number;
  /** Solo donde se pierde plata: el IVA que no se está descontando. */
  iva?: number;
  texto: string;
};

export type Cierre = {
  desde: string;
  hasta: string;
  totales: { ventas: number; compras: number; iva_debito: number; iva_credito: number; iva_a_pagar: number; cobrado: number; pagado: number };
  pendientes: Pendiente[];
  listo: boolean;
  avisos: string[];
};

const s = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

export function armarCierre(libro: Libro, datos: { hoy: string; facturasPorConfirmar: number }): Cierre {
  const suma = (campo: "ventas" | "compras" | "ivaDebito" | "ivaCredito" | "ivaAPagar" | "cobrado" | "pagado") =>
    libro.meses.reduce((t, m) => t + m[campo], 0);

  const pendientes: Pendiente[] = [];
  if (libro.hasta >= datos.hoy) {
    pendientes.push({ tipo: "mes_en_curso", cantidad: 1, texto: "El período todavía no terminó: pueden entrar más ventas y compras." });
  }
  if (datos.facturasPorConfirmar > 0) {
    const n = datos.facturasPorConfirmar;
    pendientes.push({
      tipo: "facturas_por_confirmar",
      cantidad: n,
      texto: `${s(n, "factura que llegó por correo espera", "facturas que llegaron por correo esperan")} que la confirmes.`,
    });
  }
  const sinComprobante = libro.compras.filter((c) => !c.daCredito && c.iva10 + c.iva5 > 0);
  if (sinComprobante.length > 0) {
    pendientes.push({
      tipo: "compras_sin_comprobante",
      cantidad: sinComprobante.length,
      iva: sinComprobante.reduce((t, c) => t + c.iva10 + c.iva5, 0),
      texto: `${s(sinComprobante.length, "compra", "compras")} sin número de comprobante: ese IVA no se descuenta.`,
    });
  }
  const sueltos = libro.otros.filter((o) => o.tipo === "Gasto").length;
  if (sueltos > 0) {
    pendientes.push({
      tipo: "gastos_sin_compra",
      cantidad: sueltos,
      texto: `${s(sueltos, "gasto del negocio", "gastos del negocio")} sin una compra cargada.`,
    });
  }

  return {
    desde: libro.desde,
    hasta: libro.hasta,
    totales: {
      ventas: suma("ventas"),
      compras: suma("compras"),
      iva_debito: suma("ivaDebito"),
      iva_credito: suma("ivaCredito"),
      iva_a_pagar: suma("ivaAPagar"),
      cobrado: suma("cobrado"),
      pagado: suma("pagado"),
    },
    pendientes,
    listo: pendientes.length === 0,
    avisos: libro.avisos,
  };
}
