# Idiomas y formatos

La base para usar EOS en español, inglés, portugués, alemán y chino. Qué está
prendido se decide en `lib/regional/idiomas.ts`:

| Lista | Hoy | Se amplía cuando |
| --- | --- | --- |
| `IDIOMAS_PRENDIDOS` (se pueden elegir y siguen al dispositivo) | es | las pantallas viejas ya están en `mensajes/` |
| `IDIOMAS_COMPLETOS` (el CI exige todos sus textos) | es, en, pt | alguien que hable alemán o chino revisa esos textos |
| `FORMATOS_PRENDIDOS` (se pueden elegir) | es-PY | todas las casillas y montos viejos usan `useFormato()` |

EOS abre en español. Los demás idiomas son opcionales: se eligen en el perfil, y
seguir al dispositivo es una de las opciones, no lo que pasa solo.

La tabla y la API ya aceptan los formatos e idiomas que se prendan: no hace
falta otra migración.

## En una pantalla

```tsx
import { useTranslations } from "use-intl";
import { useFormato } from "@/app/eos/components/regional/ProveedorRegional";

const t = useTranslations("common");
const f = useFormato();

<button>{t("acciones.guardar")}</button>
<p>{t("monto.entendido", { monto: f.dinero(1500000, "PYG") })}</p>
```

- Un monto entra a un texto ya escrito con `f.dinero`, nunca como número suelto:
  el texto sigue al idioma y el monto al formato, que son ajustes separados.
- Una casilla de plata lee con `f.leerDinero(texto, moneda)`. Devuelve `null` si
  no se entiende: ahí se muestra `common.monto.ilegible`, no se guarda cero. Se
  precarga con `f.paraEditar(valor, moneda)`.
- El nombre de una categoría sale de `useCategoria()`, y un error de la API, de
  `useErrores()`: el servidor todavía contesta en español, así que en otro idioma
  se muestra el mensaje de la pantalla.
- El nombre de una partida de presupuesto se guarda como texto. Si lo puso EOS,
  la API manda `clave_nombre` y se muestra con `useCategoria()(clave_nombre,
  nombre)`; si es `null`, lo escribió la persona y va `nombre`.
- Una clave que no está en `mensajes/es` no compila. Si falta en otro idioma, se
  ve en español.

- Una fecha con año sale de `diaConAnio(iso, idioma)`: "05/07" en inglés se lee
  como el 7 de mayo.

## Lo que redacta la lógica (`lib/` y `app/api/`)

El servidor no sabe en qué idioma lee la persona, así que no manda un texto
armado: manda una `Frase`, la clave de `mensajes/<idioma>/servidor.json` y sus
datos. La pantalla la escribe con `useFrases()`; el chat, los correos y los
avisos, con `enEspanol()`.

```ts
frase("pagos.cuota", { nombre: "Banco" });              // en lib/
const escribir = useFrases(); escribir(aviso);          // en la pantalla
```

Un monto o una fecha viajan sin escribir (`{ monto, moneda }`, `{ dia }`,
`{ fecha }`). Un nombre que a veces pone la persona y a veces EOS es un
`Nombrado` (`conFrase()` para armarlo, `useNombre()` para mostrarlo).

## Páginas sin sesión

Entrada, planes y pago usan `ProveedorPublico`, con el idioma guardado en el
dispositivo.

## El selector

`useRegional()` da `{ idioma, preferencias, cambiar }`.

```tsx
const { preferencias, cambiar } = useRegional();
const r = await cambiar({ idioma: "es" }); // null = como el dispositivo
if (!r.ok) mostrarError();
```

No hace falta llamar a la API desde la pantalla: `cambiar` manda la versión,
baja los textos nuevos y, si se cambió en otro dispositivo, muestra lo último
guardado. Lo que se puede elegir lo dicen `esIdiomaPrendido` y
`esFormatoPrendido`; el resto va como "Pronto". Los nombres de los idiomas salen
de `NOMBRE_DE_IDIOMA`.

La API responde `{ preferencias, version }`, y `PATCH` exige la `version` leída.

## Textos de un módulo nuevo

1. Crear `mensajes/<idioma>/budgets.json`, por lo menos en es, en y pt.
2. Sumar `"budgets"` a `ARCHIVOS` (`lib/regional/idiomas.ts`) y a `Textos`
   (`lib/regional/textos.ts`).
3. Envolver la sección, así sus textos se bajan recién al abrirla:

```tsx
<TextosDeSeccion archivo="loans"><Prestamos /></TextosDeSeccion>
```

Si es un botón o un título con poco lugar, declarar su largo máximo en
`mensajes/largos.json`.

## Lo que ya está pasado

Toda la app menos la bienvenida (`OnboardingConversacion`) y el perfil
(`ProfileView`). Lo que se carga siempre está en `ARCHIVOS_BASE`; el resto se
baja al abrir su sección.

Una sección o parte nueva en `espacios.ts` va también en `secciones.json`: una
prueba compara los dos. En pantalla se lee con `useSecciones()`.

## `npm run idiomas`

Corre en el CI. Falla si falta una clave, si los datos entre llaves no coinciden,
si un texto pasa su largo o si una pantalla suma textos sueltos. Cuando una
pantalla baja, `npm run idiomas -- --actualizar` ajusta su tope.

## Lo que todavía no cambia de idioma

El chat, el dictado, los correos, los avisos, los PDF, el mensaje para negociar
con un acreedor (lo lee el acreedor), la web pública y los textos legales. Los
motivos por los que falta un indicador del negocio (`lib/kpi/definiciones`) se
ven en español, y en otro idioma con una explicación general.
