# Contenido

**Estado:** construido (paso 8 del plan, v277) y **apagado**. El plan lo deja
así hasta después del lanzamiento. Para prenderlo: clave
(`npm run agentes -- clave contenido`), `AGENTE_CONTENIDO_DB_URL` y
`ANTHROPIC_API_KEY` en Vercel, aprobar esta versión y prender.

## Qué hace

Una vez por semana toma el tema que toca del banco (`temas.ts`, rota solo) y
le pide a **Claude Opus 5.5 por Batches** (mitad de precio, sin apuro) tres
borradores:

- un **post** para Instagram y Facebook;
- un **guion** de video corto, por escenas;
- un **artículo** para el blog.

Cuando el lote termina (casi siempre en menos de una hora; el cron mira todos
los días a las 09:00 de Asunción), los guarda en
`agentes.contenido_borradores` y te los manda por correo. **Nada se publica.**

Un borrador que dice algo de la lista prohibida (cifras con %, "ilimitado",
"TransTech", "garantizado") llega marcado con ⚠ para revisarlo con más
cuidado.

## El mensaje (`prompt.ts`)

EOS no es "anotar": es mejorar la salud financiera de personas y negocios.
Cada tema dice qué hace EOS hoy, y el borrador no puede decir más que eso. Sin
cifras ni resultados prometidos, sin estadísticas ni testimonios inventados,
sin planes, precios ni competidores, sin asesoramiento financiero, sin miedo
ni urgencia. La marca es solo "EOS".

## Costo

Unos USD 0,20 a 0,40 por semana. Tope: USD 10 por mes
(`agent_config.limites.gasto_usd_mes`).

## Lo que no hace

- No publica nada ni tiene acceso a redes.
- No lee datos de ninguna persona: solo el banco de temas.
- No le escribe a nadie más que al dueño.
