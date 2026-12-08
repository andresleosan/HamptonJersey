# AGE-16 · «Accept» envía al cliente la casa publicada en la web

**Pide Luis (reunión del 4-dic):** al aceptar una coincidencia, que el sistema mande solo al cliente la ficha de la casa. El 8-dic decidió hacerlo por fases. Esta es la primera: casas publicadas en la web de Hampton. Decisiones: [reunión del 4-dic](../reunion-2026-12-04/plan.md).

## Hoy

- Aceptar («Shortlist») solo aprueba la consulta de disponibilidad. Al cliente no le sale nada solo: una persona arma la presentación privada, la revisa (AGE-11) y manda el enlace a mano (AGE-12).
- El correo de la app sale por la cola `outbound` (`server/email.js`), solo texto y de día. De noche espera a la primera ronda de la mañana.
- La cola ya sabe retrasar un envío (`next_attempt_at`) y cancelar uno que no ha salido.
- REG-15, la alerta diaria a quien guardó una búsqueda en la web, está construida y apagada.

## Qué se construye

1. Interruptor `AGE16_ACCEPT_EMAIL_READY`, apagado. Solo lo enciende Luis.
2. Al aceptar una coincidencia de una casa publicada, se prepara el correo con la salida retrasada unos minutos. Deshacer el «Accept» o rechazar la casa en ese tiempo lo cancela.
3. Un correo por cliente y tanda, con todas las casas aceptadas en esos minutos: datos, línea de por qué (BUS-25), requisitos sin confirmar dichos como tales y enlace a la página pública.
4. Solo las coincidencias aceptadas después de encender. Una casa ya enviada a ese cliente no se repite, tampoco por REG-15.
5. Sin correo del cliente, o sin su permiso para este tipo de mensaje, no se envía y queda una tarea en el Inbox.
6. Con el interruptor encendido, la frase que dice qué aprueba el botón dice también que la casa se envía al cliente. Apagado, dice lo de hoy.
7. El texto exacto del correo queda en esta carpeta, para que Luis lo lea antes de encender.
8. Una casa que incumple un requisito obligatorio se puede aceptar desde Details (BUS-25), pero no se envía sola: queda una tarea en el Inbox para que una persona decida si la manda.

## Criterio de hecho

El de la ficha.

## Pruebas

- Servidor: aceptar y deshacer; varias casas en una tanda; casa no publicada, que no envía; aceptadas antes del encendido; cliente sin correo; repetición; apagado.
- Navegador: la frase del botón en los dos estados del interruptor.
- Revisión independiente, porque envía mensajes a personas.

## Fuera de alcance

Casas que no están en la web (AGE-17). Fotos dentro del correo. WhatsApp.
