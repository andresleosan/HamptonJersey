# AGE-19 · Decisiones de construcción (15-dic-2026)

Paso 1 del [plan](plan.md). Fuentes: el plan, el código publicado (matches, EST-14, EST-15, Sales, Rentals, ADM-06) y una
revisión independiente del diseño antes de construir.

## Dónde vive el estado

- Columnas nuevas en `matches` (migración aditiva 0135): `call_status`, `call_reason`, `call_changed_at`, `call_changed_by`.
  `matches.status` no cambia de valores: su CHECK solo admite found, shortlisted y rejected, y cambiarlo exigiría
  reconstruir la tabla.
- Un match aceptado sin estado es «Need to contact the agency». Así quedan también los aceptados antes de AGE-19.
- Un disparador limpia el estado cuando el match vuelve a «found» (Undo o Review again). Al aceptarlo otra vez, empieza
  de cero.
- Interruptor `AGE19_MATCH_STATUS_READY`. Apagado, nada lee ni escribe esas columnas.
- Historial: evento `match.call_status_changed` con quién, cuándo, de qué estado a cuál y el motivo.

## Qué hace cada estado

| Estado | El match | Además |
|---|---|---|
| Need to contact the agency | sigue aceptado | — |
| Waiting for viewing arrangement | sigue aceptado | — |
| Not interested | pasa a rechazado con el motivo (price, area, size, condition, other) | paso «not interested» de EST-14 con el mismo motivo; con «other», una nota breve |
| Property not available anymore | pasa a rechazado (motivo other) | confirmación de no disponible: canal teléfono, fuente agencia, motivo sold, let, under offer, withdrawn u other; las demás búsquedas dejan de proponer la casa |
| Deal agreed | sigue aceptado | venta o alquiler creados y la búsqueda en Agreed |

- **Cerrar es rechazar.** Así se usa una sola regla en todo el código: un match cerrado no es un aceptado vivo. Al salir de
  aceptado se retiran, como en el Undo, los correos de AGE-16 y AGE-17 que aún no hayan salido.
- **Una sola fuente para «no interesado».** El estado escribe el mismo paso que el botón «Client not interested» de EST-14,
  y la tarjeta no puede contradecirse.
- **Correcciones.** Entre los dos estados abiertos se cambia libremente. Un cierre puesto por error se deshace con «Review
  again», como cualquier rechazo, y el match vuelve a empezar. La confirmación de no disponible no se borra, porque es un
  registro append-only. Si la casa sí está disponible, se confirma en la disponibilidad de la ficha, y la tarjeta lo
  indica.
- **Deal agreed** no se puede deshacer mientras la venta esté en curso o completada, o mientras el alquiler creado desde
  el match siga sin terminar. Si la venta se cae, el flujo de Sales la marca y el match ya se puede deshacer.

## Acuerdo

- **Venta:** se crea la oferta por el precio acordado y se acepta con la lógica de Sales de hoy. Eso abre la venta con sus
  9 hitos, deja la casa en under offer y al comprador en Agreed. Las comisiones (fee, agencia y comisión compartida) y el
  estado del match van en el mismo batch de la aceptación. Antes de escribir nada, se valida todo y se comprueba lo mismo
  que comprueba la aceptación.
- **Alquiler:** se elige una propiedad gestionada o se crea con su propietario, nuevo o existente, como en Rentals (ese
  paso la deja creada aunque luego no se guarde el acuerdo; al reintentar se elige de la lista). Después, con el
  formulario New tenancy de Rentals y en un solo batch:
  - la casa pasa a let agreed;
  - se crea el inquilino con las sentencias de New tenancy;
  - se guarda su origen (ADM-06), y así EST-14 ya muestra «agreed»;
  - la búsqueda pasa a Agreed;
  - el match queda en Deal agreed.

  Antes de escribir el batch se comprueba el match y que la casa no tenga ya un inquilino de otra búsqueda.
- No se envía ningún correo ni mensaje.

## Orden

1. Migración, estados, contacto de la agencia en la tarjeta y bloqueo del Undo.
2. Acuerdo de venta.
3. Acuerdo de alquiler.
4. Panel.
5. Recorrido en el navegador.
6. Revisión independiente. Toca dinero y datos de inquilinos.
