import assert from "node:assert/strict";
import { test } from "node:test";

import { conTope, crearConexion } from "./conexion-compras.ts";

/** Como el Proxy de Capacitor: contesta una función para cualquier nombre, `then` incluido. */
function pluginDeCapacitor(anotar: string[], yaConfigurado = false) {
  return new Proxy({} as never, {
    get: (_objeto, nombre) => async () => {
      anotar.push(String(nombre));
      if (nombre === "isConfigured") return { isConfigured: yaConfigurado };
      return undefined;
    },
  });
}

function armar(yaConfigurado = false) {
  const llamadas: string[] = [];
  const conexion = crearConexion(
    async () => ({ Purchases: pluginDeCapacitor(llamadas, yaConfigurado) }),
    () => "appl_x",
  );
  return { llamadas, conexion };
}

test("se conecta aunque el plugin parezca una promesa (el cuelgue de «Ver planes»)", async () => {
  const { llamadas, conexion } = armar();
  await conTope(conexion.conectar("u1"), 1000, "conectar");
  await conexion.lista(1000);
  assert.deepEqual(llamadas, ["isConfigured", "configure"], "nunca se llama a Purchases.then()");
});

test("dos avisos de sesión juntos configuran una sola vez; otra persona entra con logIn", async () => {
  const { llamadas, conexion } = armar();
  await Promise.all([conexion.conectar("u1"), conexion.conectar("u1")]);
  assert.deepEqual(llamadas, ["isConfigured", "configure"]);
  await conexion.desconectar();
  await assert.rejects(conexion.lista(1000), /persona conectada/, "sin sesión no se lee ni se compra");
  await conexion.conectar("u2");
  assert.deepEqual(llamadas.slice(2), ["logOut", "logIn"]);
});

test("si el SDK ya estaba configurado (la página se recargó), igual se identifica a la persona", async () => {
  const { llamadas, conexion } = armar(true);
  await conexion.conectar("u1");
  assert.deepEqual(llamadas, ["isConfigured", "logIn"]);
});

test("la pantalla espera la conexión, y si no llega corta con error en vez de colgarse", async () => {
  const { conexion } = armar();
  await assert.rejects(conexion.lista(20), /sin respuesta/);
  const espera = conexion.lista(1000);
  await conexion.conectar("u1");
  await espera;
});
