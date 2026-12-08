# AGE-17 · «Accept» pregunta a la agencia y presenta la casa cuando se confirma

**Decisión de Luis (8-dic), segunda fase:** para una casa que no está en la web, «Accept» envía sola la consulta a la agencia. El correo al cliente sale cuando se registra que la casa sigue disponible, con el enlace privado. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- Tras aceptar, una persona pulsa «Prepare enquiry», elige el contacto y aprueba el texto (AGE-03, AGE-05). La respuesta de la agencia la registra una persona (AGE-06).
- La presentación privada exige disponibilidad confirmada, una foto apta (AGE-10) y la revisión de una persona (AGE-11). El enlace se manda a mano (AGE-12).
- `server/operation-policy.js` mantiene la revisión de la presentación como decisión de una persona.

## Qué se construye

1. Dos interruptores apagados, que solo enciende Luis: la consulta automática a la agencia y el correo al cliente con el enlace privado.
2. Al aceptar: si la ficha tiene un contacto utilizable, la consulta de disponibilidad se prepara, se aprueba y entra en la cola sola. Si no, queda el camino a mano de hoy y una tarea.
3. Solo disponibilidad. Las aclaraciones de requisitos siguen con su aprobación a mano.
4. Cuando se registra que la casa sigue disponible: se crea la presentación con las fotos aptas, se da por revisada por el «Accept» y sale el correo al cliente con el enlace privado, con la misma ventana para deshacer de AGE-16.
5. Sin foto apta, sin correo del cliente o con la casa ya no disponible, no se envía y queda una tarea.
6. La regla escrita cambia con fecha: con el interruptor encendido, el «Accept» de una persona es la revisión de esa presentación.

## Criterio de hecho

El de la ficha.

## Pruebas

- Servidor: con y sin contacto; respuesta disponible y no disponible; sin foto apta; aceptadas antes del encendido; cada interruptor por separado; apagado.
- Revisión independiente, porque envía mensajes y cambia una regla de revisión humana.

## Fuera de alcance

Preguntar a la agencia otra cosa que la disponibilidad. Compartir datos del cliente con la agencia.
