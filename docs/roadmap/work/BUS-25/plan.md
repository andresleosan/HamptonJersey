# BUS-25 · Matches como lista y Review con Accept, Reject y Skip

**Pide Luis (reunión del 4-dic):** en Matches, una lista con precio, dormitorios y cuántas cosas cumple y cuántas no, con un botón para ver los detalles. En Review: aceptar, rechazar o saltar, con el porqué de cada casa. Lo que incumple un requisito obligatorio no debe salir. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- `admin/src/ApplicantMatches.jsx` pinta una tarjeta completa por casa (`MatchCard.jsx`). `admin/src/Review.jsx` usa la misma tarjeta, con las teclas A, R y S. El botón dice «Shortlist».
- Cada coincidencia guarda sus comprobaciones (`checks`) y un resumen: `meets`, `pending` (algún obligatorio sin dato) o `alternative` (algún obligatorio incumplido). Hoy una casa `alternative` se guarda y se muestra.
- `APPROVAL_SCOPE` en `MatchCard.jsx` dice qué aprueba el botón: solo la consulta de disponibilidad.

## Qué se construye

1. Una función pura que, a partir de `checks`, da los tres recuentos (cumple, por confirmar, incumple) y una línea corta de por qué. Sin IA y sin enviar nada fuera.
2. Matches: lista compacta con precio, dormitorios, los tres recuentos, la línea de por qué y «Details», que abre la tarjeta de hoy.
3. Review: botones y teclas Accept, Reject y Skip. El valor guardado sigue siendo `shortlisted`.
4. Review deja fuera las coincidencias `alternative`. En Matches quedan al final, en un grupo plegado, para que nada desaparezca sin explicación.
5. `APPROVAL_SCOPE` no cambia en esta tarea, porque sigue siendo verdad. La cambia AGE-16 cuando su interruptor esté encendido.

## Criterio de hecho

El de la ficha.

## Pruebas

- Unidad: recuentos y línea de por qué para cumple, por confirmar e incumple.
- Servidor: la cola de Review no devuelve `alternative`.
- Navegador: actualizar `tests/bus15-review.e2e.cjs` (botones y frase) y añadir el recorrido de la lista, a 1280 y 390.

## Fuera de alcance

Enviar nada al cliente (AGE-16). Cambiar cómo se calcula una coincidencia. `admin/src/ApplicantDetail.jsx` lo escribe SAP-11.
