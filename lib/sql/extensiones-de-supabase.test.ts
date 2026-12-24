import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";

/*
 * El ensayo nocturno del respaldo levanta la base en un Postgres común. Una
 * migración que instala una extensión propia de Supabase lo rompe todas las
 * noches si no está en la lista: pasó con pg_net, del 17/11 al 24/12/2026.
 */
test("toda extensión que instala una migración está contemplada en el ensayo del respaldo", () => {
  const raiz = new URL("../../supabase/", import.meta.url);
  const reglas = readFileSync(new URL("pruebas/local/extensiones-de-supabase.sed", raiz), "utf8");
  const faltan = readdirSync(new URL("migrations/", raiz))
    .filter((f) => f.endsWith(".sql"))
    .flatMap((f) => {
      const sql = readFileSync(new URL(`migrations/${f}`, raiz), "utf8").replace(/--.*$/gm, "");
      return [...sql.matchAll(/create\s+extension[^;]*;/gi)].map((m) => ({ f, linea: m[0] }));
    })
    .filter(({ linea }) => !reglas.includes(`s/${linea}/`));
  assert.deepEqual(faltan, []);
});
