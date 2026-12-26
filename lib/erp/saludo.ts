/**
 * Con qué nombre saludar a un cliente en un mensaje que le va a llegar a él.
 *
 * A "Juan Pérez" se le dice "Juan". A "Ferretería López", entero: cortarlo
 * daba "Hola Ferretería". Ante la duda va entero, que a lo sumo suena formal.
 *
 * Sin dependencias: también lo usa la pantalla de Cartera.
 */

/** Rubros y formas de sociedad que dicen que el nombre es de un negocio. Sin tildes. */
const DE_NEGOCIO = new RegExp(
  "\\b(" +
    [
      "s\\.? ?a\\.?(?: ?e\\.? ?c\\.? ?a\\.?)?|s\\.? ?r\\.? ?l\\.?|e\\.? ?a\\.? ?s\\.?|s\\.? ?a\\.? ?s\\.?|ltda|cia|hnos|hermanos|e hijos|y asociados",
      "ferreteria|despensa|almacen|autoservicio|supermercado|super|minimercado|mercado|bodega|kiosco|copetin",
      "farmacia|panaderia|confiteria|carniceria|verduleria|fruteria|heladeria|pizzeria|lomiteria|restaurante?|bar|cafe|cafeteria|cantina|parrilla",
      "peluqueria|barberia|salon|spa|estetica|gimnasio|gym|clinica|consultorio|sanatorio|laboratorio|optica|veterinaria",
      "taller|gomeria|lavadero|lavanderia|repuestos|autopartes|estacion|transportes?|logistica|remises",
      "libreria|imprenta|grafica|papeleria|jugueteria|zapateria|boutique|tienda|bazar|muebleria|carpinteria|herreria|vidrieria|joyeria|floreria|modas|confecciones",
      "comercial|distribuidora|importadora|exportadora|mayorista|proveedora|casa|centro|estudio|agencia|inmobiliaria|constructora|construcciones|materiales|electricidad|electronica|informatica",
      "empresa|grupo|corporacion|compania|industrias?|fabrica|servicios|soluciones|sistemas|negocios|inversiones|consultora|estancia|agropecuaria|agroganadera|ganadera|vivero",
      "hotel|hostal|posada|escuela|colegio|instituto|universidad|academia|fundacion|asociacion|cooperativa|iglesia|parroquia|municipalidad|club|comision|consorcio|condominio|edificio",
    ].join("|") +
    ")(?![a-z0-9])",
);

/** "Don Juan", "Dra. Ana": la primera palabra no es el nombre. */
const TRATAMIENTO = /^(don|dona|sr|sra|srta|senor|senora|dr|dra|doctor|doctora|lic|ing|arq|abg|prof|la|el|los|las|lo)\b/;

const plano = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Vacío si no hay nombre: quien arma el mensaje saluda sin él. */
export function nombreParaSaludar(nombre: string | null | undefined, tipo?: string | null): string {
  const entero = (nombre ?? "").trim().replace(/\s+/g, " ");
  // El tipo solo sirve cuando dice "empresa": "persona" es lo que queda si nadie lo eligió.
  if (tipo === "empresa") return entero;
  const p = plano(entero);
  // Con números, "&", comas ("Pérez, Juan") o comillas no es un nombre y un apellido.
  if (/[\d&,"“”/()]/.test(p) || TRATAMIENTO.test(p) || DE_NEGOCIO.test(p)) return entero;
  return entero.split(" ")[0];
}
