# Reunión del 4-dic-2026 · decisiones y plan

Luis recorrió el panel con el equipo el 4 de diciembre y pidió cambios. Del 6 al 8 de diciembre contestó, pregunta a pregunta, lo que faltaba por decidir. Este documento es la referencia de esas decisiones y del orden de trabajo. Cada tarea tiene su ficha y su plan.

## 1. Decisiones de Luis

| Fecha | Tema | Decisión |
| --- | --- | --- |
| 6-dic | Carpetas internas de Drive | Las carpetas y los archivos cuyo nombre dice que es material interno o que no se anuncia se tratan como «Records»: nunca se leen. Hecho en PUB-21. |
| 8-dic | «Accept» en una coincidencia | Por fases. Casa publicada en la web: unos minutos después de aceptar, por si se quiere deshacer, sale solo un correo al cliente con los datos, por qué encaja y el enlace a la página pública. Casa que no está en la web: «Accept» envía sola la consulta a la agencia, y el correo al cliente sale cuando se registra que sigue disponible, con el enlace privado. El correo es solo texto. Cada envío tiene su interruptor, que solo enciende Luis. |
| 8-dic | Inbox | «Approve» en el aviso de un solicitante nuevo pasa la búsqueda a Searching y la asigna a la persona por defecto, que se elige en un ajuste del panel. |
| 8-dic | Etapas | «Viewing» sale de la lista de etapas: durante Searching ya se hacen visitas. |
| 8-dic | Review | Botones Accept, Reject y Skip. No aparecen las casas que incumplen un requisito obligatorio; las que no dan el dato salen marcadas «por confirmar». |
| 8-dic | Por qué sí o por qué no | La línea de recomendación se calcula con reglas, sin IA. Un modelo puede añadirse más adelante con otra decisión, porque exigiría enviarle los requisitos del cliente. |
| 8-dic | Canales | «Channels» sustituye a «Advertisers» en el menú y muestra la última lectura de cada agencia. El barrido pasa a semanal y se construyen lectores por tandas para los canales permitidos, primero las agencias con más propiedades. |
| 8-dic | 90 días de búsqueda | A los 90 días el cliente recibe un correo. La búsqueda sigue activa. Sin respuesta en 14 días, tarea en el Inbox. Si confirma, los 90 días vuelven a empezar. Nunca se cierra sola. |
| 7-dic | Hermes para Hampton | Ya decidido en el [plan de Agent](../agent/plan-interfaz-agent.md): un Hermes dedicado solo a Hampton. Aquí no se vuelve a decidir. |

Lo que estas decisiones cambian de las reglas anteriores:

- **Alcance de «Accept».** Hasta ahora aceptar una coincidencia solo aprobaba la consulta de disponibilidad a la agencia. Con AGE-16 y AGE-17 encendidas, aceptar también aprueba presentarla al cliente. La revisión de cada presentación por una persona pasa a ser ese «Accept».
- **Consulta automática.** AGE-01, el correo automático a la agencia, se había sustituido por la consulta aprobada a mano. AGE-17 lo recupera solo para la pregunta de disponibilidad.
- **Barrido.** BUS-08 nació diario. Pasa a semanal hasta que la lectura sea eficaz; después puede volver a diario.

## 2. Las ocho tareas

| Tanda | Tarea | Qué consigue el equipo | Estado |
| --- | --- | --- | --- |
| 1 | [NOT-12](../NOT-12/plan.md) | Aprobar un solicitante desde el Inbox con un clic. | Hecha el 8-dic |
| 1 | [SAP-11](../SAP-11/plan.md) | Lista de etapas sin «Viewing». | Hecha el 8-dic |
| 1 | [BUS-25](../BUS-25/plan.md) | Matches como lista, Review con Accept, Reject y Skip, y el porqué de cada casa. | Hecha el 8-dic |
| 1 | [BUS-26](../BUS-26/plan.md) | Página Channels con la última lectura de cada agencia. | Hecha el 8-dic |
| 2 | [AGE-16](../AGE-16/plan.md) | «Accept» envía al cliente la casa publicada en la web. | Pendiente |
| 2 | [BUS-27](../BUS-27/plan.md) | Lectores de agencias por tandas. Empieza por averiguar por qué los actuales no leen. | [Diagnóstico](../BUS-27/diagnostico.md) hecho; espera una decisión de Luis |
| 2 | [SAP-12](../SAP-12/plan.md) | Aviso al cliente a los 90 días. | Pendiente |
| 3 | [AGE-17](../AGE-17/plan.md) | «Accept» pregunta a la agencia y presenta la casa cuando se confirma. | Pendiente |

El barrido semanal no lleva ficha propia: es un cambio fechado de BUS-08. Se hace al final, porque después cada comprobación en producción espera al lunes siguiente. El día de la semana queda como un valor de configuración, para volver a diario sin tocar código.

## 3. Lo que queda para Luis

- **Persona por defecto del Inbox.** NOT-12 está publicada: elegirla en Inbox › Default person. Si aún no tiene acceso al panel, darla de alta.
- **Bienvenida automática y persona por defecto.** Decir si una búsqueda que la bienvenida pasa sola a Searching, sin que nadie pulse «Approve», se asigna también a esa persona. Hoy no se asigna. Recomendado: sí.
- **Dónde corren los lectores de agencias (BUS-27).** En el servidor propio, una vez por semana (recomendado), o esperar al Hermes dedicado.
- **Interruptores de envío.** Encender los de AGE-16, AGE-17 y SAP-12 cuando estén construidos, después de leer el texto exacto de cada correo.
- **Lector de la cola de propiedades.** Decir si quiere que el panel avise de los documentos que no pudo leer. Es un cambio en el servidor del lector.
- **Segundo grill-me de Agent.** Decidir si la lectura de mercado y la redacción de correos, que hoy hacen los Hermes de la oficina, se mudan al Hermes dedicado.

## 4. Más adelante, sin ficha todavía

Bandeja única con Messenger e Instagram, barra superior más simple, uso desde el móvil y sesión que no se cierre. Luis los nombró en la reunión como posteriores.
