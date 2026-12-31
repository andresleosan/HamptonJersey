# Prioridades, avisos y propuestas privadas

El equipo empieza en **Priorities and follow-ups**. Cada fila abre el aviso de origen, la búsqueda o la presentación de esa búsqueda. La sesión del panel determina el acceso. Al entrar desde Telegram se conserva la ruta durante el inicio de sesión.

## Recorrido y controles

1. El alta usa el enlace existente entre contacto y búsqueda. Una repetición se compara con la operación y categoría activas. Si cambian o los identificadores señalan a dos personas, el equipo decide antes de crear otra búsqueda o actualizar datos.
2. Al guardar requisitos o un inmueble, el motor recalcula coincidencias en ambos sentidos. Una retirada o un cambio incompatible impide aceptar una sugerencia antigua. El trabajo periódico recupera hasta dos búsquedas interrumpidas por pasada, con un máximo de tres intentos por búsqueda en 24 horas.
3. La consulta de Work activa la clasificación en Hampton aproximadamente cada cinco minutos. Las tareas urgentes y vencidas aparecen primero. La aplicación registra referencias, códigos y revisiones en el historial. Una consulta repetida no duplica actuaciones. Las gestiones de alquiler tienen su propia lista.
4. Tras más de 14 días sin contacto, el equipo ve las búsquedas agrupadas por contacto. Solo se propone un texto de seguimiento si la fase y los controles de comunicación lo permiten. Una oposición, una pausa de comunicaciones o una revisión de privacidad o conservación retienen el borrador. El texto se prepara en el panel con plantillas. La respuesta a Work no incluye clientes.
5. Las sugerencias privadas parten de coincidencias ya seleccionadas por una persona. Exigen confirmación de disponibilidad de los últimos 14 días y fotos autorizadas. Se excluyen opciones ya presentadas o en trámite. Al abrir la cola se comprueban hasta diez selecciones aprobadas sin enviar. Las demás quedan para comprobación en su ficha.
6. Crear una selección guarda un borrador. La primera aprobación humana entrega el enlace una sola vez. Un cambio de contenido obliga a revisarlo de nuevo. El equipo lo envía y registra el envío real. Abrir el panel o el resumen no envía nada. Work carece de aprobación sobre clientes, enlaces y cierres.
7. El cierre automático sigue en la operación de origen que puede demostrar la resolución. La revisión pendiente se conserva si faltan pruebas. El contador de propuestas es por búsqueda y se distingue de la marca manual **Ready for the team**.

## Verificación y recuperación

- Pruebas con base local y datos ficticios en `tests/server/hampton-triage.test.mjs`, `search-recovery.test.mjs`, `notifications.test.mjs`, `hermes.test.mjs` y `private-presentations.test.mjs`.
- Navegador aislado a 1280 y 390 píxeles con `telegram-links`, `notification-tasks`, `sap09-quick-actions` y `age11-presentation-review`. El avisador se comprueba aparte con Telegram simulado.
- Para comprobar en servicio, leer la última pasada en el panel y contrastar la siguiente con la anterior. Comprobar los enlaces del próximo resumen ordinario sin provocar mensajes.
- Para pausar la clasificación, publicar con `HERMES_TRIAGE_READY` a `"0"`. Las rutas de lectura siguen disponibles. Para revertir todo el lote, recuperar primero el avisador anterior sin retroceder su cursor y revertir los commits en orden inverso. Conservar las aprobaciones y los eventos.

## Comprobación antes de aceptar una coincidencia

Desde **New matches** se abre **Review match checks**. En un aviso concreto, **Check matches** vuelve a evaluar cada pareja con las condiciones actuales. El panel identifica qué falta, qué preferencias se incumplen y qué fichas se excluyen. Una inscripción repetida sigue pendiente de comparación.

Por encargo de Luis del 31 de diciembre, Hermes prepara opciones para revisión humana en cuanto hay coincidencias. La función de Work revisa hasta 20 avisos por pasada y continúa por el siguiente. El historial guarda cantidades y una huella del resultado. El mismo resultado para la misma revisión no se duplica. Las visitas al panel vuelven a consultar las fichas sin crear eventos.

Se eligen hasta tres inmuebles que cumplen los requisitos conocidos y las preferencias comprobadas. Para entrar necesitan publicación de Hampton, anuncio comprobado en las últimas 24 horas o confirmación vigente. El equipo ve los datos que faltan. Una búsqueda en pausa, la fecha de mudanza vencida, una restricción de contacto, una retirada, pruebas contradictorias o una presentación previa impiden proponer automáticamente esa opción. Las consultas en curso se señalan y se evita redactarlas de nuevo.

Un anuncio visible permite investigar. La presentación privada sigue exigiendo selección humana, confirmación de la operación en los últimos 14 días, fotos aptas y aprobación. Esta pantalla carece de acciones de envío y de aceptación. En la pantalla de coincidencias, **Accept** sí puede iniciar un correo. El equipo debe comprobar el destinatario y disponer de autorización antes de utilizarlo.

Se prueba con datos ficticios en `tests/server/match-screening.test.mjs` y `tests/telegram-links.e2e.cjs`. Para pausar la preparación se puede publicar `HERMES_MATCH_SCREENING_READY = "0"` en Pages. Se preservan los registros y el resto de las tareas de Hermes.

## Consultas automáticas a agencias

El 31 de diciembre Luis autorizó a Hampton a preguntar por disponibilidad y permisos de fotografías para uso privado. La autorización cubre la selección pendiente revisada y las nuevas altas desde la fecha de activación. La comprobación de esa selección usa la misma huella de revisión previa. La cola histórica restante se conserva para el equipo.

Work prepara hasta cinco consultas por pasada. Se necesita una selección residencial vigente, una dirección inequívoca de agencia en el directorio, un anuncio público permitido con verificación reciente y el servicio de correo operativo. Se excluyen direcciones de clientes, visitas y personal. Si el contacto o el origen no sirven se deja constancia para revisión. Los textos incluyen la referencia de Hampton y el anuncio público. No incluyen información de la búsqueda.

Una consulta general abierta se comparte por inmueble y operación. Su creación, la reserva de correo y el historial se guardan juntos. Si la misma agencia tiene pendiente otra consulta de esa selección sin pregunta sobre fotos, se puede añadir la pregunta pendiente al nuevo correo. La respuesta del hilo compartido aparece en las dos fichas. El equipo registra por separado la prueba que corresponde a cada una.

El cartero toma la plantilla fija `agency_check` tras volver a comprobar las condiciones. Un cambio incompatible devuelve la consulta al equipo. Ante un resultado incierto, revisar el correo enviado antes de actuar. La aceptación del proveedor acredita únicamente el envío y permite cerrar su tarea específica. La respuesta, la disponibilidad y el permiso de las fotos se revisan por separado. Se mantienen pendientes las decisiones sobre coincidencias y destinatarios.

Para pausar, publicar `HERMES_AGENCY_CHECKS_READY = "0"` tanto en Pages como en Jobs. Revisar las consultas en curso y las que regresen al equipo al caducar. Mantener la fecha original de autorización. No activar el correo de enlaces al cliente ni invocar **Accept** por esta vía. Pruebas en `tests/server/agency-checks.test.mjs` y recorridos aislados de avisos, consultas y aceptación.

## Respuestas y revisión privada

El lector de correo de Hermes comprueba los hilos de los últimos 30 días. En el siguiente ciclo de Work, `HERMES_AGENCY_REPLIES_READY` activa el análisis local de las respuestas enlazadas con las consultas de las agencias. Se comprueban la dirección del remitente, el hilo, las referencias, la vigencia del anuncio y la búsqueda. La disponibilidad y el permiso explícito para compartir en privado con posibles inquilinos o compradores se evalúan por inmueble. Pueden llegar por separado en el mismo hilo. Se consideran hasta seis mensajes recientes y un máximo de 14 días para la evidencia. Cuando se mencionan varias viviendas hace falta identificar cada una.

Hermes prepara el borrador sin emitir un enlace ni enviar correo. Las dudas, negativas, condiciones, mensajes automáticos, formatos que impiden verificar el texto y datos contradictorios quedan para una persona. El panel guarda referencias a las pruebas. El texto de la agencia se lee en la sesión autenticada. En Telegram el aviso privado incluye solo la ruta del caso. La cola de propuestas sirve también para recuperar una revisión si falla el aviso.

Cualquier administrador actual puede comprobar la evidencia, registrar la disponibilidad y revisar los originales en el almacenamiento privado. El equipo debe comprobar los derechos de cada foto y que esté libre de marcas. Si falta un original, la aprobación queda bloqueada hasta disponer de una imagen autorizada. Al firmar se comprueban de nuevo la selección, los datos actuales y las fotos. Queda completada la tarea de propuesta que se acaba de aprobar y, si existe, la consulta parcial verificada con su respuesta complementaria. Se conservan las dudas independientes y las tareas de coincidencias. La firma genera un enlace privado inactivo una sola vez y conserva quién aprobó. El contacto con el cliente requiere la autorización expresa de Luis y se registra después del envío manual.

La pausa de esta revisión se realiza publicando `HERMES_AGENCY_REPLIES_READY = "0"` en Pages. Mantener `AGE17_CLIENT_LINK_EMAIL_READY = "0"` y conservar los registros de consultas, permisos, borradores y aprobaciones. Si hay otra respuesta o cambia la selección, revisar los hechos antes de continuar.
