import assert from "node:assert/strict";
import { test } from "node:test";

import { enlaceDeCobro } from "./cobro-whatsapp.ts";
import { nombreParaSaludar } from "./saludo.ts";

test("a una persona se la saluda por su primer nombre", () => {
  for (const [nombre, esperado] of [
    ["Juan Pérez", "Juan"],
    ["  Ana   Gómez ", "Ana"],
    ["Beto", "Beto"],
    ["María José Barrios", "María"],
    ["Rosa Casal", "Rosa"],
    ["Marcos Salas", "Marcos"],
    ["Elena Barboza", "Elena"],
    ["Lorena Cía", "Lorena Cía"],
  ]) assert.equal(nombreParaSaludar(nombre), esperado);
});

test("a un negocio, por su nombre entero", () => {
  for (const nombre of [
    "Ferretería López",
    "FERRETERIA LOPEZ",
    "Despensa Doña Rosa",
    "López Hermanos",
    "Kuarahy S.A.",
    "Kuarahy SRL",
    "Kuarahy S. R. L.",
    "Kuarahy E.A.S.",
    "Pérez & Asociados",
    "Rapidito 24",
    "Pérez, Juan",
    "Don Carlos",
    "Dra. Ana Gómez",
    "La Esquina",
  ]) assert.equal(nombreParaSaludar(nombre), nombre);
});

test("si está cargado como empresa, entero aunque el nombre no lo diga", () => {
  assert.equal(nombreParaSaludar("Kuarahy Tech", "empresa"), "Kuarahy Tech");
  assert.equal(nombreParaSaludar("Ferretería López", "persona"), "Ferretería López");
  assert.equal(nombreParaSaludar(null, "empresa"), "");
  assert.equal(nombreParaSaludar("   "), "");
});

test("el enlace de cobro saluda igual", () => {
  const texto = (nombre: string, tipo?: string) =>
    decodeURIComponent(enlaceDeCobro({ nombre, tipo, monto: 1, dias: 1, telefono: "0981123456" }, "PYG", String)!.split("?text=")[1]);
  assert.match(texto("Ferretería López"), /^Hola Ferretería López, te escribo/);
  assert.match(texto("Kuarahy Tech", "empresa"), /^Hola Kuarahy Tech, /);
  assert.match(texto("Ana Gómez"), /^Hola Ana, /);
  assert.match(texto(""), /^Hola, te escribo/);
});
