# SAP-11 · Etapas de la búsqueda sin «Viewing»

**Pide Luis (reunión del 4-dic):** mientras una búsqueda está en Searching ya se hacen visitas. «Viewing» como etapa aparte sobra. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- Las etapas salen de `OPTIONS.stages` en `server/applicants.js`: New, Searching, Viewing, Offer / Application, Agreed, Completed, Paused y Lost.
- Las usan el filtro de `admin/src/Applicants.jsx`, el selector de `admin/src/ApplicantDetail.jsx`, la validación de `server/routes/applicants.js`, `server/measurement-funnel.js` y el embudo de `server/insights.js`, que tiene un paso «viewing».
- Ningún proceso mueve sola una búsqueda a Viewing. Sales acepta que una búsqueda venga de esa etapa.

## Qué se construye

1. «Viewing» deja de ofrecerse en el selector y en el filtro. Una búsqueda que ya la tenga la conserva y muestra su nombre.
2. El servidor sigue leyendo el valor guardado, pero no acepta un cambio nuevo hacia esa etapa.
3. Embudo de Insights: el paso de visitas se calcula con las visitas reservadas, o se retira si no se puede calcular bien. La opción tomada se anota en la ficha.

## Criterio de hecho

El de la ficha. La forma de lo que lee la web pública (`GET /api/applicants/options`) no cambia.

## Pruebas

- Servidor: no se puede mover a Viewing; una búsqueda en Viewing se lee y se puede mover a otra etapa; el embudo da cifras coherentes.
- Navegador: selector y filtro sin la opción, a 1280 y 390.

## Fuera de alcance

Renombrar otras etapas. Las marcas por casa (interesado, completado, no interesado) no cambian en esta tarea. `admin/src/MatchCard.jsx`, `Review.jsx` y `ApplicantMatches.jsx` los escribe BUS-25.
