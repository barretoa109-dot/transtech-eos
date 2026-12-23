import test from "node:test";
import assert from "node:assert/strict";

import { NO_SALIO_EL_INFORME } from "../eos/pedido-de-informe.ts";
import {
  accionesEnTypeScript,
  adjuntosEnTypeScript,
  atiendeTypeScript,
  conversar,
  etapaDelGateway,
  gatewayEnTypeScript,
} from "./conversar.ts";
import { MODELO, MODELO_PRINCIPAL, PROMPT_SISTEMA } from "./sistema.ts";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-9222-222222222222";
const UUID_C = "33333333-3333-4333-a333-333333333333";

function payload(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    request_id: UUID_A,
    usuario_id: UUID_B,
    conversacion_id: UUID_C,
    mensaje: "¿cómo voy este mes?",
    ...extra,
  };
}

function respuestaDeOpenAI(texto: string) {
  return {
    id: "resp_1",
    status: "completed",
    model: MODELO,
    output: [{ type: "message", content: [{ type: "output_text", text: texto }] }],
    usage: { input_tokens: 10, output_tokens: 5 },
  };
}

/**
 * Corre `conversar` con un OpenAI de mentira.
 *
 * Devuelve además lo que se le mandó, que es la mitad de lo que hay que
 * probar: que el prompt del sistema viaje entero y que el modelo sea el mismo
 * que usa n8n.
 */
async function conFetchFalso(
  responder: () => Promise<Response> | Response,
  entrada = payload(),
): Promise<{ resultado: Awaited<ReturnType<typeof conversar>>; enviado: Record<string, unknown> | null }> {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  let enviado: Record<string, unknown> | null = null;

  globalThis.fetch = (async (_url: unknown, opciones?: { body?: string }) => {
    enviado = opciones?.body ? JSON.parse(opciones.body) : null;
    return responder();
  }) as unknown as typeof fetch;

  try {
    return { resultado: await conversar(entrada), enviado };
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
}

function ok(cuerpo: unknown): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

// ---------------------------------------------------------------------------
// La bandera
// ---------------------------------------------------------------------------

test("sin la bandera el gateway en TypeScript no se usa", () => {
  const flag = process.env.EOS_GATEWAY_TS;
  const clave = process.env.OPENAI_API_KEY;
  try {
    process.env.OPENAI_API_KEY = "sk-x";

    delete process.env.EOS_GATEWAY_TS;
    assert.equal(gatewayEnTypeScript(), false);

    process.env.EOS_GATEWAY_TS = "0";
    assert.equal(gatewayEnTypeScript(), false);

    process.env.EOS_GATEWAY_TS = "1";
    assert.equal(gatewayEnTypeScript(), true);

    // Con la bandera pero sin clave tampoco: prenderla sola dejaría a todo el
    // mundo sin respuesta.
    delete process.env.OPENAI_API_KEY;
    assert.equal(gatewayEnTypeScript(), false);
  } finally {
    if (flag === undefined) delete process.env.EOS_GATEWAY_TS;
    else process.env.EOS_GATEWAY_TS = flag;
    if (clave === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = clave;
  }
});

test("sin clave no intenta nada y devuelve null", async () => {
  const clave = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  try {
    assert.equal(await conversar(payload()), null);
  } finally {
    if (clave !== undefined) process.env.OPENAI_API_KEY = clave;
  }
});

// ---------------------------------------------------------------------------
// Qué se le manda a OpenAI
// ---------------------------------------------------------------------------

test("manda el mismo modelo y el prompt del sistema entero", async () => {
  const { enviado } = await conFetchFalso(() =>
    ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Bien.", acciones: [] }))),
  );

  const cuerpo = enviado as unknown as {
    model: string;
    input: { role: string; content: { type: string; text?: string }[] }[];
  };

  assert.equal(cuerpo.model, MODELO);
  assert.equal(cuerpo.input[0].role, "system");
  assert.equal(cuerpo.input[0].content[0].text, PROMPT_SISTEMA, "el prompt del sistema llegó recortado");
  assert.equal(cuerpo.input[1].role, "user");
});

test("con promptSistema, manda ESE texto en vez del de siempre (Fase 3 del diseño multiagente)", async () => {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  let enviado: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_url: unknown, opciones?: { body?: string }) => {
    enviado = opciones?.body ? JSON.parse(opciones.body) : null;
    return ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Bien.", acciones: [] })));
  }) as unknown as typeof fetch;

  try {
    await conversar(payload(), { promptSistema: "NÚCLEO DE PRUEBA, SIN ERP" });
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }

  const cuerpo = enviado as unknown as { input: { role: string; content: { text?: string }[] }[] };
  assert.equal(cuerpo.input[0].content[0].text, "NÚCLEO DE PRUEBA, SIN ERP");
});

test("con un adjunto delega en n8n sin llamar a OpenAI", async () => {
  const original = process.env.EOS_GATEWAY_TS_IMAGENES;
  delete process.env.EOS_GATEWAY_TS_IMAGENES;
  let llamadas = 0;
  try {
    const { resultado, enviado } = await conFetchFalso(
      () => {
        llamadas += 1;
        return ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Veo el ticket.", acciones: [] })));
      },
      payload({ archivo: { nombre: "t.png", tipo: "image/png", base64: "AAAA" } }),
    );
    assert.deepEqual(resultado, { estado: "delegar", motivo: "adjunto" });
    assert.equal(enviado, null);
    assert.equal(llamadas, 0, "no puede gastar ni esperar a OpenAI para después delegar");
  } finally {
    if (original === undefined) delete process.env.EOS_GATEWAY_TS_IMAGENES;
    else process.env.EOS_GATEWAY_TS_IMAGENES = original;
  }
});

test("la bandera de adjuntos arranca apagada y solo se prende con 1", () => {
  const original = process.env.EOS_GATEWAY_TS_IMAGENES;
  try {
    delete process.env.EOS_GATEWAY_TS_IMAGENES;
    assert.equal(adjuntosEnTypeScript(), false);
    process.env.EOS_GATEWAY_TS_IMAGENES = "true";
    assert.equal(adjuntosEnTypeScript(), false);
    process.env.EOS_GATEWAY_TS_IMAGENES = "1";
    assert.equal(adjuntosEnTypeScript(), true);
  } finally {
    if (original === undefined) delete process.env.EOS_GATEWAY_TS_IMAGENES;
    else process.env.EOS_GATEWAY_TS_IMAGENES = original;
  }
});

test("con la bandera de adjuntos, la imagen viaja en el turno del usuario", async () => {
  const original = process.env.EOS_GATEWAY_TS_IMAGENES;
  process.env.EOS_GATEWAY_TS_IMAGENES = "1";
  let resultado;
  try {
    resultado = await conFetchFalso(
      () => ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Veo el ticket.", acciones: [] }))),
      payload({ archivo: { nombre: "t.png", tipo: "image/png", base64: "AAAA" } }),
    );
  } finally {
    if (original === undefined) delete process.env.EOS_GATEWAY_TS_IMAGENES;
    else process.env.EOS_GATEWAY_TS_IMAGENES = original;
  }
  const { enviado } = resultado;

  const cuerpo = enviado as unknown as {
    input: { content: { type: string; image_url?: string }[] }[];
  };
  const imagen = cuerpo.input[1].content.find((c) => c.type === "input_image");
  assert.equal(imagen?.image_url, "data:image/png;base64,AAAA");
});

// ---------------------------------------------------------------------------
// Conversación pura: responde este camino
// ---------------------------------------------------------------------------

test("sin acciones responde acá mismo", async () => {
  const { resultado } = await conFetchFalso(() =>
    ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Vas bien.", acciones: [] }))),
  );

  assert.equal(resultado?.estado, "respondido");
  assert.ok(resultado?.estado === "respondido" && resultado.cuerpo.respuesta === "Vas bien.");
  assert.ok(resultado?.estado === "respondido" && resultado.cuerpo.tokens_entrada === 10);
});

// ---------------------------------------------------------------------------
// El modelo barato (paso 4 del enrutamiento)
// ---------------------------------------------------------------------------

const BARATO = "modelo-barato-de-prueba";

/** Como `conFetchFalso`, pero con una respuesta por llamada y guardando cada modelo pedido. */
async function conVariasRespuestas(
  respuestas: Array<() => Promise<Response> | Response>,
  modelo: string | null = BARATO,
): Promise<{ resultado: Awaited<ReturnType<typeof conversar>>; modelos: string[] }> {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  const modelos: string[] = [];
  globalThis.fetch = (async (_url: unknown, opciones?: { body?: string }) => {
    modelos.push(String(JSON.parse(opciones?.body ?? "{}").model));
    const responder = respuestas[modelos.length - 1];
    if (!responder) throw new Error("llamada de más");
    return responder();
  }) as unknown as typeof fetch;

  try {
    return { resultado: await conversar(payload({ mensaje: "hola" }), { modelo }), modelos };
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
}

const charla = (texto: string) => () => ok(respuestaDeOpenAI(JSON.stringify({ respuesta: texto, acciones: [] })));

test("sin modelo barato pregunta una sola vez al de siempre y lo anota", async () => {
  const { resultado, modelos } = await conVariasRespuestas([charla("Hola.")], null);
  assert.deepEqual(modelos, [MODELO]);
  assert.ok(resultado?.estado === "respondido");
  assert.equal(resultado.cuerpo.metadata.modelo, MODELO);
  assert.equal(resultado.cuerpo.metadata.enrutado, undefined);
});

test("con modelo barato, un saludo lo contesta el barato con una sola llamada", async () => {
  const { resultado, modelos } = await conVariasRespuestas([charla("¡Hola! ¿En qué te ayudo?")]);
  assert.deepEqual(modelos, [BARATO]);
  assert.ok(resultado?.estado === "respondido");
  assert.equal(resultado.cuerpo.respuesta, "¡Hola! ¿En qué te ayudo?");
  assert.equal(resultado.cuerpo.metadata.modelo, BARATO);
  assert.equal(resultado.cuerpo.metadata.enrutado, "simple");
});

test("si el barato pide una acción, se descarta y el turno lo decide el de siempre", async () => {
  const pideVenta = () =>
    ok(
      respuestaDeOpenAI(
        JSON.stringify({ respuesta: "Listo.", acciones: [{ tipo: "REGISTRAR_VENTA", datos: {} }] }),
      ),
    );
  const { resultado, modelos } = await conVariasRespuestas([pideVenta, charla("Hola, ¿qué necesitás?")]);
  assert.deepEqual(modelos, [BARATO, MODELO]);
  assert.ok(resultado?.estado === "respondido");
  assert.equal(resultado.cuerpo.respuesta, "Hola, ¿qué necesitás?");
  assert.equal(resultado.cuerpo.metadata.modelo, MODELO);
  assert.equal(resultado.cuerpo.metadata.enrutado, "volvio_por_accion");
});

test("si el barato arma un documento, también vuelve al de siempre", async () => {
  const conDocumento = () =>
    ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Acá está.", acciones: [], documento: { titulo: "x", bloques: [] } })));
  const { modelos } = await conVariasRespuestas([conDocumento, charla("Hola.")]);
  assert.deepEqual(modelos, [BARATO, MODELO]);
});

test("si el barato no devuelve una respuesta usable, vuelve al de siempre", async () => {
  for (const vacio of [() => ok(respuestaDeOpenAI(JSON.stringify({ acciones: [] }))), () => ok({ sin: "texto" })]) {
    const { resultado, modelos } = await conVariasRespuestas([vacio, charla("Hola.")]);
    assert.deepEqual(modelos, [BARATO, MODELO]);
    assert.ok(resultado?.estado === "respondido" && resultado.cuerpo.respuesta === "Hola.");
  }
});

test("un nombre de modelo barato que OpenAI no conoce no le cuesta nada a la persona", async () => {
  const { resultado, modelos } = await conVariasRespuestas([
    () => new Response("", { status: 404 }),
    charla("Hola."),
  ]);
  assert.deepEqual(modelos, [BARATO, MODELO]);
  assert.ok(resultado?.estado === "respondido");
  assert.equal(resultado.cuerpo.metadata.modelo, MODELO);
  assert.equal(resultado.cuerpo.metadata.enrutado, "volvio_por_error");
});

test("si el barato se pasa del tiempo, no se pregunta otra vez: n8n, como cualquier timeout", async () => {
  const { resultado, modelos } = await conVariasRespuestas([
    () => {
      const error = new Error("abortado");
      error.name = "AbortError";
      throw error;
    },
  ]);
  assert.deepEqual(modelos, [BARATO]);
  assert.equal(resultado, null);
});

test("si fallan los dos, se cae a n8n", async () => {
  const { resultado } = await conVariasRespuestas([
    () => new Response("", { status: 500 }),
    () => new Response("", { status: 500 }),
  ]);
  assert.equal(resultado, null);
});

// ---------------------------------------------------------------------------
// timeoutMs: un pedido de documento puede necesitar más que los 20 s de siempre
// ---------------------------------------------------------------------------

/*
 * Caso real, 25/10/2026: un pedido de Excel grande se caía tres veces
 * seguidas a los 20 s. `TIMEOUT_DOCUMENTO_MS` (procesar-mensaje.ts, cuando
 * `elegirModelo` marca el turno con motivo "documento") manda un `timeoutMs`
 * más largo. Acá se prueba que `conversar` de verdad lo respeta, con un
 * valor chico para que la prueba no tarde los 20 s de siempre: si
 * `timeoutMs` se ignorara, esta prueba colgaría hasta el default.
 */
test("un timeoutMs más corto que el de siempre se respeta, no el de siempre", async () => {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  const inicio = Date.now();
  globalThis.fetch = ((_url: unknown, opciones?: { signal?: AbortSignal }) =>
    new Promise((_resolve, reject) => {
      opciones?.signal?.addEventListener("abort", () => {
        const error = new Error("abortado");
        error.name = "AbortError";
        reject(error);
      });
    })) as unknown as typeof fetch;

  try {
    const resultado = await conversar(payload({ mensaje: "hola" }), { modelo: null, timeoutMs: 15 });
    assert.equal(resultado, null);
    assert.ok(
      Date.now() - inicio < 2_000,
      "se abortó cerca de los 15 ms pedidos; si tardó más, timeoutMs no se está usando",
    );
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
});

test("pedir como barato el mismo modelo de siempre no hace dos llamadas", async () => {
  const { resultado, modelos } = await conVariasRespuestas([charla("Hola.")], MODELO);
  assert.deepEqual(modelos, [MODELO]);
  assert.ok(resultado?.estado === "respondido");
  assert.equal(resultado.cuerpo.metadata.enrutado, undefined);
});

// ---------------------------------------------------------------------------
// La red: todo lo que sale mal termina en n8n
// ---------------------------------------------------------------------------

test("con acciones se aparta y delega en n8n", async () => {
  // El nodo que arma los jobs sigue en n8n: esta etapa no lo mueve.
  const { resultado } = await conFetchFalso(() =>
    ok(
      respuestaDeOpenAI(
        JSON.stringify({
          respuesta: "Lo dejo listo.",
          acciones: [{ tipo: "REGISTRAR_VENTA", datos: {} }],
        }),
      ),
    ),
  );

  assert.equal(resultado?.estado, "delegar");
  assert.ok(resultado?.estado === "delegar" && resultado.motivo === "REGISTRAR_VENTA");
});

test("si OpenAI responde con error, se cae a n8n", async () => {
  const { resultado } = await conFetchFalso(() => new Response("nope", { status: 500 }));
  assert.equal(resultado, null);
});

test("si OpenAI rechaza la clave, se cae a n8n", async () => {
  const { resultado } = await conFetchFalso(() => new Response("", { status: 401 }));
  assert.equal(resultado, null);
});

test("si se corta la red, se cae a n8n", async () => {
  const { resultado } = await conFetchFalso(() => {
    throw new Error("ECONNRESET");
  });
  assert.equal(resultado, null);
});

test("si el cuerpo no es JSON, se cae a n8n", async () => {
  const { resultado } = await conFetchFalso(() => new Response("<html>502</html>", { status: 200 }));
  assert.equal(resultado, null);
});

test("una entrada inválida se delega en vez de romper", async () => {
  // n8n va a fallar igual, pero conservar el comportamiento de hoy es lo único
  // que esta etapa se compromete a no cambiar.
  const { resultado } = await conFetchFalso(
    () => ok(respuestaDeOpenAI("x")),
    payload({ request_id: "no-es-uuid" }),
  );
  assert.equal(resultado, null);
});

test("nunca lanza: siempre devuelve algo que quien llama pueda leer", async () => {
  for (const romper of [
    () => {
      throw new Error("boom");
    },
    () => new Response("", { status: 503 }),
    () => ok(null),
    () => ok({ sin: "texto" }),
  ]) {
    const { resultado } = await conFetchFalso(romper);
    assert.ok(resultado === null || resultado.estado === "respondido" || resultado.estado === "delegar");
  }
});

// ---------------------------------------------------------------------------
// Etapa 2: las acciones
// ---------------------------------------------------------------------------

/** Prende la etapa 2 completa mientras corre `correr`. */
async function conEtapa2<T>(correr: () => Promise<T>): Promise<T> {
  const previo = {
    flag: process.env.EOS_GATEWAY_TS,
    acciones: process.env.EOS_GATEWAY_TS_ACCIONES,
    base: process.env.EOS_N8N_BASE_URL,
    sec: process.env.EOS_WORKER_GATE_SECRET,
  };

  process.env.EOS_GATEWAY_TS = "1";
  process.env.EOS_GATEWAY_TS_ACCIONES = "1";
  process.env.EOS_N8N_BASE_URL = "https://n8n.ejemplo";
  process.env.EOS_WORKER_GATE_SECRET = "sec";

  try {
    return await correr();
  } finally {
    for (const [clave, valor] of [
      ["EOS_GATEWAY_TS", previo.flag],
      ["EOS_GATEWAY_TS_ACCIONES", previo.acciones],
      ["EOS_N8N_BASE_URL", previo.base],
      ["EOS_WORKER_GATE_SECRET", previo.sec],
    ] as const) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  }
}

/** Una respuesta del modelo que pide registrar una venta. */
const PIDE_VENTA = JSON.stringify({
  respuesta: "Lo dejo listo para que confirmes.",
  acciones: [{ tipo: "REGISTRAR_VENTA", datos: { items: [{ producto: "pan", cantidad: 3 }] } }],
});

/**
 * Como `conFetchFalso`, pero con dos destinos: OpenAI y el worker. Devuelve
 * además cuántas veces se llamó a cada uno, que es lo que hay que mirar.
 */
async function conOpenAIyWorker(
  respuestaModelo: string,
  respuestaWorker: () => Response,
): Promise<{
  resultado: Awaited<ReturnType<typeof conversar>>;
  aOpenAI: number;
  alWorker: number;
}> {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  let aOpenAI = 0;
  let alWorker = 0;

  globalThis.fetch = (async (url: unknown) => {
    if (String(url).includes("openai.com")) {
      aOpenAI += 1;
      return new Response(JSON.stringify(respuestaDeOpenAI(respuestaModelo)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    alWorker += 1;
    return respuestaWorker();
  }) as unknown as typeof fetch;

  try {
    const resultado = await conEtapa2(() => conversar(payload()));
    return { resultado, aOpenAI, alWorker };
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
}

test("la bandera de acciones es aparte de la de la etapa 1", async () => {
  const clave = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  try {
    await conEtapa2(async () => {
    assert.equal(accionesEnTypeScript(), true);

    // Con la etapa 1 prendida y la 2 apagada, las acciones siguen en n8n.
    process.env.EOS_GATEWAY_TS_ACCIONES = "0";
    assert.equal(gatewayEnTypeScript(), true);
    assert.equal(accionesEnTypeScript(), false);
    process.env.EOS_GATEWAY_TS_ACCIONES = "1";

    // Sin las variables del worker tampoco se prende sola.
    delete process.env.EOS_WORKER_GATE_SECRET;
    assert.equal(accionesEnTypeScript(), false);
    });
  } finally {
    if (clave === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = clave;
  }
});

test("un turno de negocio saltea la etapa 1 sola, pero entra con la etapa 2", async () => {
  const previo = { acciones: process.env.EOS_GATEWAY_TS_ACCIONES, clave: process.env.OPENAI_API_KEY };
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  try {
    await conEtapa2(async () => {
      // Con la etapa 2 prendida entran los dos. Antes del arreglo el de negocio
      // iba a n8n igual, y la etapa 2 nunca atendía una venta.
      assert.equal(atiendeTypeScript(false), true);
      assert.equal(atiendeTypeScript(true), true);

      // Con la etapa 1 sola, el de negocio va directo a n8n: evita la doble
      // llamada a OpenAI que cortó el chat el 24/09/2026.
      process.env.EOS_GATEWAY_TS_ACCIONES = "0";
      assert.equal(atiendeTypeScript(false), true);
      assert.equal(atiendeTypeScript(true), false);

      // La bandera de la etapa 2 sin las variables del worker no alcanza.
      process.env.EOS_GATEWAY_TS_ACCIONES = "1";
      delete process.env.EOS_N8N_BASE_URL;
      assert.equal(atiendeTypeScript(true), false);

      // Sin la etapa 1, nada entra, esté como esté la 2.
      process.env.EOS_N8N_BASE_URL = "https://n8n.ejemplo";
      process.env.EOS_GATEWAY_TS = "0";
      assert.equal(atiendeTypeScript(false), false);
      assert.equal(atiendeTypeScript(true), false);
    });
  } finally {
    if (previo.acciones === undefined) delete process.env.EOS_GATEWAY_TS_ACCIONES;
    else process.env.EOS_GATEWAY_TS_ACCIONES = previo.acciones;
    if (previo.clave === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previo.clave;
  }
});

test("la etapa que se publica es la que atiende, no la bandera suelta", async () => {
  const previo = {
    acciones: process.env.EOS_GATEWAY_TS_ACCIONES,
    worker: process.env.EOS_GATEWAY_TS_WORKER,
    clave: process.env.OPENAI_API_KEY,
  };
  process.env.OPENAI_API_KEY = "sk-de-prueba";
  delete process.env.EOS_GATEWAY_TS_WORKER;

  try {
    await conEtapa2(async () => {
      assert.equal(etapaDelGateway(), 2);

      process.env.EOS_GATEWAY_TS_WORKER = "1";
      assert.equal(etapaDelGateway(), 3);
      delete process.env.EOS_GATEWAY_TS_WORKER;

      // La bandera de la etapa 2 sin la URL de n8n no atiende: se publica 1.
      delete process.env.EOS_N8N_BASE_URL;
      assert.equal(etapaDelGateway(), 1);
      process.env.EOS_N8N_BASE_URL = "https://n8n.ejemplo";

      process.env.EOS_GATEWAY_TS_ACCIONES = "0";
      assert.equal(etapaDelGateway(), 1);

      delete process.env.OPENAI_API_KEY;
      assert.equal(etapaDelGateway(), 0);
    });
  } finally {
    for (const [nombre, valor] of [
      ["EOS_GATEWAY_TS_ACCIONES", previo.acciones],
      ["EOS_GATEWAY_TS_WORKER", previo.worker],
      ["OPENAI_API_KEY", previo.clave],
    ] as const) {
      if (valor === undefined) delete process.env[nombre];
      else process.env[nombre] = valor;
    }
  }
});

test("con la etapa 2 apagada, una acción se delega en n8n", async () => {
  const { resultado } = await conFetchFalso(() =>
    ok(respuestaDeOpenAI(PIDE_VENTA)),
  );
  assert.equal(resultado?.estado, "delegar");
});

test("con la etapa 2 prendida, la acción se ejecuta y no se delega", async () => {
  const { resultado, alWorker } = await conOpenAIyWorker(PIDE_VENTA, () =>
    new Response(JSON.stringify({ ok: true, executed: true, accion: "REGISTRAR_VENTA", respuesta: "Venta lista." }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );

  assert.equal(resultado?.estado, "completado");
  assert.equal(alWorker, 1);
  assert.ok(resultado?.estado === "completado" && resultado.cuerpo.respuesta.includes("Venta lista."));
  assert.ok(
    resultado?.estado === "completado" &&
      resultado.cuerpo.worker.acciones_ejecutadas.includes("REGISTRAR_VENTA"),
  );
});

test("si el worker falla, NO se delega: se informa", async () => {
  // Delegar haría que n8n vuelva a mandar el mismo job, y la venta podría
  // cargarse dos veces. Se reporta y se termina.
  const { resultado, aOpenAI } = await conOpenAIyWorker(PIDE_VENTA, () =>
    new Response("", { status: 500 }),
  );

  assert.equal(resultado?.estado, "completado", "se delegó después de haber mandado un job");
  assert.equal(aOpenAI, 1, "se volvió a llamar a OpenAI por un job ya mandado");
  assert.ok(
    resultado?.estado === "completado" && resultado.cuerpo.respuesta.includes("No pude completar"),
  );
  assert.ok(resultado?.estado === "completado" && resultado.cuerpo.worker.ok === false);
});

test("un reintento reconocido por el gate no se cuenta como ejecución", async () => {
  const { resultado } = await conOpenAIyWorker(PIDE_VENTA, () =>
    new Response(
      JSON.stringify({ ok: true, executed: true, idempotent: true, accion: "REGISTRAR_VENTA" }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    ),
  );

  assert.ok(resultado?.estado === "completado");
  if (resultado?.estado === "completado") {
    assert.deepEqual(resultado.cuerpo.worker.acciones_ejecutadas, []);
    assert.deepEqual(resultado.cuerpo.worker.acciones_idempotentes, ["REGISTRAR_VENTA"]);
  }
});

test("la conversación pura no toca el worker aunque la etapa 2 esté prendida", async () => {
  const { resultado, alWorker } = await conOpenAIyWorker(
    JSON.stringify({ respuesta: "Vas bien.", acciones: [] }),
    () => new Response("{}", { status: 200 }),
  );

  assert.equal(resultado?.estado, "respondido");
  assert.equal(alWorker, 0, "se dio la vuelta al worker para no hacer nada");
});

// ---------------------------------------------------------------------------
// encargado-08: cuando la IA no responde, quien llama se entera
// ---------------------------------------------------------------------------

async function motivoDeCaida(responder: () => Promise<Response> | Response, modelo: string | null = null) {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";
  globalThis.fetch = (async () => responder()) as unknown as typeof fetch;
  let motivo: string | null = null;
  try {
    const resultado = await conversar(payload({ mensaje: "vendí 3 bolsas a 180 mil" }), {
      modelo,
      alFallarIA: (m) => {
        motivo = m;
      },
    });
    return { resultado, motivo };
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
}

test("un 503 de OpenAI se avisa como caída, y sigue devolviendo null", async () => {
  const { resultado, motivo } = await motivoDeCaida(() => new Response("", { status: 503 }));
  assert.equal(resultado, null);
  assert.equal(motivo, "http_503");
});

test("un 429 y un corte de red también son caída", async () => {
  assert.equal((await motivoDeCaida(() => new Response("", { status: 429 }))).motivo, "http_429");
  assert.equal(
    (
      await motivoDeCaida(() => {
        throw new Error("ECONNRESET");
      })
    ).motivo,
    "red",
  );
});

test("una clave rechazada NO es caída: no se arregla esperando, va a n8n", async () => {
  const { resultado, motivo } = await motivoDeCaida(() => new Response("", { status: 401 }));
  assert.equal(resultado, null);
  assert.equal(motivo, null);
});

// ---------------------------------------------------------------------------
// GPT 6 Sol como principal, GPT 5.5 de respaldo (01/10/2026)
// ---------------------------------------------------------------------------

async function conPrincipal(
  respuestas: Array<() => Promise<Response> | Response>,
  principal: string | null = MODELO_PRINCIPAL,
): Promise<{ resultado: Awaited<ReturnType<typeof conversar>>; modelos: string[]; esfuerzos: unknown[] }> {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";

  const modelos: string[] = [];
  const esfuerzos: unknown[] = [];
  globalThis.fetch = (async (_url: unknown, opciones?: { body?: string }) => {
    const cuerpo = JSON.parse(opciones?.body ?? "{}");
    modelos.push(String(cuerpo.model));
    esfuerzos.push(cuerpo.reasoning?.effort);
    const responder = respuestas[modelos.length - 1];
    if (!responder) throw new Error("llamada de más");
    return responder();
  }) as unknown as typeof fetch;

  try {
    return { resultado: await conversar(payload({ mensaje: "¿cómo vengo?" }), { principal }), modelos, esfuerzos };
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
}

test("con principal, lo contesta gpt-6-sol con una sola llamada, con el esfuerzo medido, y se anota", async () => {
  const { resultado, modelos, esfuerzos } = await conPrincipal([charla("Vas bien.")]);
  assert.deepEqual(modelos, [MODELO_PRINCIPAL]);
  assert.deepEqual(esfuerzos, ["low"]);
  assert.ok(resultado?.estado === "respondido");
  assert.equal(resultado.cuerpo.metadata.modelo, MODELO_PRINCIPAL);
  assert.equal(resultado.cuerpo.metadata.enrutado, "principal");
});

test("si el principal contesta algo ilegible o falla, lo contesta gpt-5.5 antes de hacer nada", async () => {
  for (const malo of [() => ok({ sin: "texto" }), () => new Response("", { status: 404 })]) {
    const { resultado, modelos } = await conPrincipal([malo, charla("Vas bien.")]);
    assert.deepEqual(modelos, [MODELO_PRINCIPAL, MODELO]);
    assert.ok(resultado?.estado === "respondido" && resultado.cuerpo.respuesta === "Vas bien.");
    assert.equal(resultado.cuerpo.metadata.modelo, MODELO);
    assert.equal(resultado.cuerpo.metadata.enrutado, "principal_volvio");
  }
});

test("si el turno es complejo (principal = gpt-5.5), una sola llamada al completo", async () => {
  const { modelos } = await conPrincipal([charla("Vas bien.")], MODELO);
  assert.deepEqual(modelos, [MODELO]);
});

// ---------------------------------------------------------------------------
// Streaming
// ---------------------------------------------------------------------------

function sse(texto: string, response: unknown): Response {
  const mitad = Math.floor(texto.length / 2);
  const ev = (o: object) => `event: x\ndata: ${JSON.stringify(o)}\n\n`;
  const cuerpo =
    ev({ type: "response.output_text.delta", delta: texto.slice(0, mitad) }) +
    ev({ type: "response.output_text.delta", delta: texto.slice(mitad) }) +
    ev({ type: "response.completed", response });
  return new Response(cuerpo, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

async function conStreaming(
  responder: () => Response,
  opciones: Parameters<typeof conversar>[1] = {},
) {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";
  let enviado: Record<string, unknown> | null = null;
  globalThis.fetch = (async (_url: unknown, o?: { body?: string }) => {
    enviado = o?.body ? JSON.parse(o.body) : null;
    return responder();
  }) as unknown as typeof fetch;
  try {
    const resultado = await conversar(payload(), opciones);
    return { resultado, enviado: enviado as Record<string, unknown> | null };
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
}

test("streaming: pide stream:true, avisa el texto y devuelve el mismo cuerpo que sin streaming", async () => {
  const json = JSON.stringify({ respuesta: "Vas bien este mes.", acciones: [] });
  const response = respuestaDeOpenAI(json);
  const deltas: string[] = [];

  const { resultado, enviado } = await conStreaming(() => sse(json, response), {
    alTexto: (d) => deltas.push(d),
  });
  const sinStream = await conFetchFalso(() => ok(response));

  assert.equal(enviado?.stream, true);
  assert.equal(deltas.join(""), "Vas bien este mes.");
  assert.equal(resultado?.estado, "respondido");
  // Lo único que cambia entre las dos corridas es el reloj.
  const sinReloj = (r: unknown) => {
    const copia = structuredClone(r) as { cuerpo: { metadata: Record<string, unknown> } };
    delete copia.cuerpo.metadata.modelo_ms;
    return copia;
  };
  assert.deepEqual(sinReloj(resultado), sinReloj(sinStream.resultado));
  assert.equal(sinStream.enviado?.stream, undefined);
});

test("streaming: sin alTexto la llamada es la de siempre (no manda stream)", async () => {
  const response = respuestaDeOpenAI(JSON.stringify({ respuesta: "ok", acciones: [] }));
  const { enviado } = await conFetchFalso(() => ok(response));
  assert.equal("stream" in (enviado ?? {}), false);
});

test("streaming: un stream cortado antes del final cae a n8n (null), avisando que se reinicie", async () => {
  let reinicios = 0;
  const cortado = new Response('event: x\ndata: {"type":"response.output_text.delta","delta":"{\\"respuesta\\":\\"ho"}\n\n', {
    status: 200,
  });
  const { resultado } = await conStreaming(() => cortado, { alTexto: () => {}, alReiniciar: () => reinicios++ });
  assert.equal(resultado, null);
  assert.equal(reinicios, 1);
});

// ---------------------------------------------------------------------------
// Una promesa no es una respuesta (04/12/2026)
// ---------------------------------------------------------------------------

test("si el modelo solo promete revisar, se le pregunta una vez más y queda la respuesta completa", async () => {
  const fetchOriginal = globalThis.fetch;
  const claveOriginal = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "sk-de-prueba";
  const enviados: Array<Record<string, unknown>> = [];
  const respuestas = [
    JSON.stringify({ respuesta: "Voy a revisar los cobros y pagos del negocio de este mes.", acciones: [{ tipo: "VER_DASHBOARD", datos: {} }] }),
    JSON.stringify({ respuesta: "Flujo de caja de diciembre\n\nEntró: Gs. 4.500.000\nSalió: Gs. 3.200.000", acciones: [] }),
  ];
  globalThis.fetch = (async (_url: unknown, opciones?: { body?: string }) => {
    enviados.push(opciones?.body ? JSON.parse(opciones.body) : {});
    return ok(respuestaDeOpenAI(respuestas[enviados.length - 1]));
  }) as unknown as typeof fetch;

  let reinicios = 0;
  try {
    const resultado = await conversar(payload({ mensaje: "Analizá el flujo de caja del mes" }), {
      alReiniciar: () => {
        reinicios += 1;
      },
    });
    assert.equal(enviados.length, 2);
    assert.equal(resultado?.estado, "respondido");
    if (resultado?.estado !== "respondido") return;
    assert.match(resultado.cuerpo.respuesta, /Gs\. 4\.500\.000/);
    assert.equal(resultado.cuerpo.requiere_worker, false);
    assert.deepEqual(resultado.cuerpo.acciones, []);
    assert.equal(resultado.cuerpo.metadata.promesa, "completada");
    assert.equal(resultado.cuerpo.tokens_salida, 10);
    assert.equal(reinicios, 1);
    const segundo = JSON.stringify(enviados[1]);
    assert.match(segundo, /no hay una segunda vuelta/);
  } finally {
    globalThis.fetch = fetchOriginal;
    if (claveOriginal === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = claveOriginal;
  }
});

test("una respuesta con contenido no se vuelve a preguntar", async () => {
  const { resultado } = await conFetchFalso(() =>
    ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Este mes entraron Gs. 4.500.000.", acciones: [] }))),
  );
  assert.equal(resultado?.estado, "respondido");
  if (resultado?.estado !== "respondido") return;
  assert.equal(resultado.cuerpo.metadata.promesa, undefined);
});

test("si el segundo intento tampoco trae la respuesta, se dice la verdad en vez de prometer", async () => {
  for (const segunda of [
    () => ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Voy a analizar los números.", acciones: [] }))),
    () => new Response("caído", { status: 500 }),
  ]) {
    let llamadas = 0;
    const { resultado } = await conFetchFalso(() => {
      llamadas += 1;
      return llamadas === 1
        ? ok(respuestaDeOpenAI(JSON.stringify({ respuesta: "Voy a revisar los cobros y pagos.", acciones: [] })))
        : segunda();
    });
    assert.equal(llamadas, 2, "un solo reintento");
    assert.equal(resultado?.estado, "respondido");
    if (resultado?.estado !== "respondido") return;
    assert.equal(resultado.cuerpo.respuesta, NO_SALIO_EL_INFORME);
    assert.equal(resultado.cuerpo.metadata.promesa, "sin_completar");
  }
});
