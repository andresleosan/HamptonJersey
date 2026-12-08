# NOT-12 · Aprobar un solicitante nuevo desde el Inbox

**Pide Luis (reunión del 4-dic):** ver el aviso en el Inbox y aprobar ahí mismo, sin abrir la ficha. La búsqueda pasa a Searching y queda asignada a la persona por defecto. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- El aviso de solicitante nuevo enlaza a la ficha. La etapa y la persona se cambian a mano dentro.
- NOT-09 ya tiene acciones de un clic (`QUICK` en `server/notification-query.js`, `admin/src/InboxTask.jsx`). NOT-11 ya tiene responsable por aviso.
- AUT-25 da la bienvenida a las búsquedas de la web que siguen en New y sin asignar. Cuando el correo sale, las pasa a Searching (`server/applicant-welcome.js`).

## Qué se construye

1. Acción «Approve» en el aviso de solicitante nuevo: etapa Searching, persona por defecto y aviso resuelto, en una sola operación y con su evento en el historial.
2. Ajuste del panel «persona por defecto del Inbox», guardado en `app_settings` y elegido entre las personas activas. Vacío es válido.
3. Convivencia con AUT-25: aprobar antes de que salga la bienvenida no la cancela. La asignación se aplica al aprobar, o cuando la bienvenida deja la búsqueda en Searching.
4. Avisos sin asignar: se muestran como de la persona por defecto al leerlos. Los avisos abiertos no se reescriben en la base.

## Criterio de hecho

El de la ficha. Además: un segundo clic no hace nada, y quien no puede editar la búsqueda no puede aprobarla.

## Pruebas

- Servidor: aprobar con y sin persona por defecto, con bienvenida pendiente, con el aviso ya resuelto y sin permiso.
- Navegador: un recorrido propio a 1280 y 390. Modelo: `tests/not0809-inbox-actions.e2e.cjs`.

## Fuera de alcance

Cambiar quién puede ver qué. Reasignar en bloque los avisos existentes. `admin/src/App.jsx` lo escribe BUS-26 y `server/applicants.js` lo escribe SAP-11.
