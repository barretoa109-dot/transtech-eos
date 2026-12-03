/**
 * La conexión con RevenueCat, separada de la pantalla para poder probarla.
 *
 * ⚠️ NUNCA devolver `Purchases` desde una promesa (ni desde una función
 * `async`). Es un Proxy de Capacitor que contesta una función para CUALQUIER
 * nombre, `then` incluido. JavaScript lo toma por otra promesa, llama a
 * `Purchases.then()`, que no existe en el lado nativo, y la espera no termina
 * nunca: ni éxito ni error. Así se colgaba «Ver planes» en el iPhone
 * (02/12/2026). Se devuelve el módulo, y `Purchases` se lee de él en el momento.
 */

type Minimo = {
  isConfigured(): Promise<{ isConfigured: boolean }>;
  configure(opciones: { apiKey: string; appUserID: string }): Promise<void>;
  logIn(opciones: { appUserID: string }): Promise<unknown>;
  logOut(): Promise<unknown>;
};

/** Corta una espera que no termina. No usarla al comprar: ahí la persona está frente a la hoja de Apple. */
export function conTope<T>(tarea: Promise<T>, ms: number, que: string): Promise<T> {
  let reloj: ReturnType<typeof setTimeout>;
  const tope = new Promise<never>((_, rechazar) => {
    reloj = setTimeout(() => rechazar(new Error(`${que}: sin respuesta en ${ms / 1000} s`)), ms);
  });
  return Promise.race([tarea, tope]).finally(() => clearTimeout(reloj));
}

export function crearConexion<M extends { Purchases: Minimo }>(importar: () => Promise<M>, clave: () => string) {
  let sdk: Promise<M> | null = null;
  let configurado = false;
  let usuarioActual: string | null = null;
  // De a una: al abrir la app llegan juntas la sesión guardada y el evento de
  // sesión, y las dos configurarían el SDK.
  let cola: Promise<void> = Promise.resolve();

  let avisar: () => void = () => {};
  const primeraConexion = new Promise<void>((ok) => {
    avisar = ok;
  });

  function modulo(): Promise<M> {
    // Import dinámico: en la web el paquete ni se descarga.
    sdk ??= importar().catch((error) => {
      sdk = null;
      throw error;
    });
    return sdk;
  }

  function enFila(tarea: () => Promise<void>): Promise<void> {
    const turno = cola.then(tarea);
    cola = turno.catch(() => {});
    return turno;
  }

  return {
    conectar: (usuarioId: string): Promise<void> =>
      enFila(async () => {
        if (usuarioActual === usuarioId) return;
        // Si el cambio de persona falla, que no quede comprando a nombre de la anterior.
        usuarioActual = null;
        const m = await modulo();
        if (!configurado) {
          const { isConfigured } = await m.Purchases.isConfigured();
          // Si la página se recargó, el SDK nativo sigue configurado, quizás con otra persona.
          if (isConfigured) await m.Purchases.logIn({ appUserID: usuarioId });
          else await m.Purchases.configure({ apiKey: clave(), appUserID: usuarioId });
          configurado = true;
        } else {
          await m.Purchases.logIn({ appUserID: usuarioId });
        }
        usuarioActual = usuarioId;
        avisar();
      }),

    desconectar: (): Promise<void> =>
      enFila(async () => {
        if (!configurado || !usuarioActual) return;
        const m = await modulo();
        try {
          await m.Purchases.logOut();
        } catch {
          // RevenueCat tira si el usuario ya era anónimo: no hay nada que cerrar.
        }
        usuarioActual = null;
      }),

    /** El módulo, cuando RevenueCat ya sabe quién es la persona. Sin eso no se lee ni se compra nada. */
    async lista(ms = 15_000): Promise<M> {
      await conTope(primeraConexion.then(() => cola), ms, "Conexión con RevenueCat");
      if (!usuarioActual) throw new Error("RevenueCat no tiene una persona conectada");
      return modulo();
    },
  };
}
