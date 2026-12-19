# AGE-21 · El dueño de las casas de Hampton, a mano en Shortlisted

Decisión de Luis del 19-dic-2026 («si»): el contacto del dueño de las casas de Hampton (nombre, teléfono y correo, solo para el equipo) sale en Shortlisted igual que el de las agencias. Hoy la fila de una casa de Hampton dice «Confirm availability with its owner», pero no da ningún número.

## Dónde se guarda: donde la app ya lo busca

El dueño es una entrada de **Advertisers** de tipo «Individual» u «Organisation», con la ficha en sus «Listing IDs». Así lo definió OFE-02 para mandar las ofertas al vendedor (`server/offer-emails.js`), y así lo leen ya:

- la tarjeta del match y Shortlisted, que muestran el contacto de cualquier anunciante enlazado (AGE-19);
- la consulta de disponibilidad para copiar (AGE-03);
- la respuesta anotada, que queda como confirmación «owner» (AGE-06).

De ahí salen también el aviso anual de revisión y el borrado de datos personales (AGE-14). Por eso no hay tabla nueva, ni migración, ni interruptor. En producción no hay ningún dueño enlazado a una casa de Hampton: el sitio existía, pero nadie lo había llenado.

## Qué cambia

1. **La fila y la tarjeta.**
   - En una casa de Hampton, el dueño se marca «owner».
   - Si no hay dueño, la fila lo dice y ofrece «Add the owner».
2. **«Add the owner»** abre el alta de Advertisers ya rellena: tipo «Individual», la ficha en «Listing IDs» y un contacto con un teléfono. Basta escribir el nombre, el teléfono y el correo, y guardar.
3. **Procedencia (BUS-07).** Hoy cualquier anunciante enlazado convierte la ficha en «co-listed». Registrar al dueño haría de la casa de Hampton una casa de otra agencia:
   - las visitas pedirían el acuerdo del «anunciante» (SAP-09);
   - el cliente no podría reservar la visita al momento;
   - la ficha diría «Co-listed · <nombre del dueño>».

   Desde ahora, un «Individual» u «Organisation» de una casa de Hampton es su dueño y no la hace «co-listed». Una agencia sí, como hasta hoy. Fuera de las casas de Hampton nada cambia: un particular que anuncia su casa sigue contando.
4. **Ningún envío nuevo (AGE-17).** El «Accept» de una casa que no está en la web pregunta solo al único anunciante con correo, sea del tipo que sea. Con el dueño registrado, una casa de Hampton fuera de la web le escribiría a su dueño sin que nadie lo decida. Desde ahora no lo hace: queda la tarea del Inbox, que dice que se llame al dueño. Escribirle solo sería una decisión de Luis.

«Casa de Hampton» significa lo mismo que en AGE-18 y en la tarjeta: publicada en su web, o con sus propias fotos (`media.origin = 'hampton'`).

## Lo que ya pasa y conviene saber

En una venta, si la ficha tiene un solo dueño con un solo correo, OFE-02 prepara solo el borrador del correo de cada oferta. Una persona lo aprueba antes de que salga, como hasta hoy.

## Pruebas

- **Servidor, primero las que fallan:**
  - procedencia: una casa de Hampton con su dueño sigue «hampton», y SAP-09 no la trata como de otra agencia;
  - una agencia la sigue haciendo «co-listed», y un particular en una ficha que no es de Hampton también;
  - AGE-17: un «Accept» no envía nada al dueño de una casa de Hampton fuera de la web, y una tarea dice que se le llame; con una agencia, la consulta sale como antes;
  - Shortlisted: la fila de una casa de Hampton trae al dueño con su tipo.
- **Navegador aislado a 1280 y 390.** La fila sin dueño ofrece «Add the owner». El alta se abre rellena; tras guardarla, la fila muestra el `tel:` y el `mailto:` del dueño. No queda nada en cola para enviar.

## Fuera de esta tarea

- El texto de la consulta para copiar dice «Hampton Estates has interest in…», pensado para una agencia. Con el dueño se puede ajustar al pegarlo; si molesta, va a MEJORAS.
- Una «Organisation» dueña queda como confirmación «agency» al anotar su respuesta (AGE-06). También va a MEJORAS.
