# SAP-12 · Aviso al cliente a los 90 días de búsqueda

**Pide Luis (reunión del 4-dic):** un máximo de 90 días. Después se le escribe al cliente para que actualice sus datos o diga si ya encontró algo. El 8-dic decidió que la búsqueda sigue activa. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- Ninguna búsqueda activa llega a 90 días antes del 26-ene-2027.
- AUT-25 ya envía un correo de texto fijo a cada solicitante nuevo de la web y trata su respuesta.
- BUS-17 abre una revisión interna a los 21 días sin opción completa. Es interna: no escribe al cliente.
- La pausa automática por inactividad se retiró (AGE-13): una búsqueda solo la cierra una persona.

## Qué se construye

1. Interruptor `SAP12_NINETY_DAYS_READY`, apagado. Solo lo enciende Luis.
2. Reloj: una búsqueda activa que cumple 90 días desde su alta, o desde la última confirmación del cliente, recibe un correo de texto fijo. Uno por ciclo.
3. Respuesta: confirmar o actualizar reinicia los 90 días y queda en el historial.
4. Sin respuesta en 14 días: una tarea en el Inbox para llamarlo. La búsqueda sigue activa.
5. Migración aditiva para guardar la fecha del aviso y la de la última confirmación.
6. Antes de encender se cuenta cuántas búsquedas superan ya los 90 días y se anota en la ficha.
7. El texto exacto del correo queda en esta carpeta, para que Luis lo lea antes de encender.

## Criterio de hecho

El de la ficha.

## Pruebas

- Servidor: día 89; día 90; segundo aviso, que no sale; confirmación, que reinicia; día 104 sin respuesta; búsqueda cerrada o pausada; apagado.
- Revisión independiente, porque envía mensajes a personas y lleva migración.

## Fuera de alcance

Pausar o cerrar búsquedas. WhatsApp.
