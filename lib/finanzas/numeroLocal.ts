/**
 * Leer un número escrito por una persona, un banco o una planilla.
 *
 * La misma regla que `eos_leer_monto` (v223) en la base, para que un monto no
 * valga una cosa por el chat y otra por un correo o un documento:
 *
 *  · Con punto Y coma, el último es el decimal: "1.234,56", "1,234.56".
 *  · Una sola clase repetida separa miles: "1.500.000".
 *  · Un solo separador con tres cifras detrás separa miles si adelante hay de
 *    una a tres: "1.250". Con más adelante no puede ser un grupo de miles:
 *    "146473.876" son ciento cuarenta y seis mil. Con un cero, tampoco: "0.125".
 *  · En cualquier otro caso es decimal: "12.50", "1500000.00".
 *
 * `null` si los grupos no cierran ("1.50.000"): una lectura dudosa se vuelve a
 * pedir, no se adivina. No mira la moneda; que un guaraní no tiene centavos lo
 * decide quien llama.
 */
export function leerNumeroLocal(crudo: string): number | null {
  const texto = crudo.trim().replace(/[.,]+$/, "");
  if (!/^\d[\d.,]*$/.test(texto)) return null;

  const puntos = texto.split(".").length - 1;
  const comas = texto.split(",").length - 1;

  let decimal = "";
  if (puntos > 0 && comas > 0) {
    decimal = texto.lastIndexOf(",") > texto.lastIndexOf(".") ? "," : ".";
  } else if (puntos + comas === 1) {
    const signo = puntos ? "." : ",";
    if (!/^[1-9]\d{0,2}[.,]\d{3}$/.test(texto)) decimal = signo;
  }

  const corte = decimal ? texto.lastIndexOf(decimal) : texto.length;
  const entero = texto.slice(0, corte);
  if (!/^(\d+|\d{1,3}(\.\d{3})+|\d{1,3}(,\d{3})+)$/.test(entero)) return null;

  const valor = Number(`${entero.replace(/[.,]/g, "")}.${texto.slice(corte + 1) || "0"}`);
  return Number.isFinite(valor) ? valor : null;
}
