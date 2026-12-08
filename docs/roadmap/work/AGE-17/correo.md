# AGE-17 · Los correos

Este archivo lo escribe la prueba `tests/server/age-17-accept-agency.test.mjs` desde las plantillas reales, con casas inventadas. Si una plantilla cambia y este archivo no, la prueba falla. Para escribirlo de nuevo: `AGE17_WRITE_CORREO=1 node --test tests/server/age-17-accept-agency.test.mjs`.

## 1. A la agencia, al aceptar (interruptor `AGE17_AGENCY_ENQUIRY_READY`)

Es el texto de la consulta de disponibilidad de AGE-03, el mismo que una persona aprobaría a mano. Sale en cuanto se acepta, a la única agencia de la ficha con correo, aprobado en nombre de quien aceptó. No nombra al cliente ni su hogar. Las aclaraciones de requisitos no se envían solas.

Asunto: `Enquiry about Example two-bedroom apartment, St Helier (our reference HE-R000)`

```text
Hello,

Hampton Estates has interest in Example two-bedroom apartment, St Helier (our reference HE-R000), advertised to let.

Could you please confirm whether it is still available, and which days and times would suit a viewing?

Thank you,
Hampton Estates
```

## 2. Al cliente, cuando se confirma la disponibilidad (interruptor `AGE17_CLIENT_LINK_EMAIL_READY`)

- Sale 10 minutos después de registrarse que la casa sigue disponible (no desde el «Accept», que puede ser de días antes), por la misma cola que el resto del correo de la app. Deshacer el «Accept» en ese tiempo retira el correo y revoca el enlace.
- Solo texto y en inglés: sin fotos (están en la página del enlace), sin notas internas, sin datos de la agencia ni de otros clientes.
- Solo cuentan las coincidencias aceptadas después de encender el interruptor. Sin foto apta (AGE-10), sin correo del cliente, o si el cliente se opuso o está en la lista de supresión, no se envía y queda una tarea en el Inbox.
- El enlace del ejemplo es inventado: el real son 256 bits al azar, y solo se guarda su huella (el texto del correo en cola lleva el enlace, como todo correo).

### Una casa, todo confirmado

Asunto: `A property confirmed available for your search with Hampton Estates`

```text
Hello,

We have chosen a property for your search with Hampton Estates and checked that it is still available:

Example two-bedroom apartment
- Price: £1,800 a month
- Bedrooms: 2
- Parish: St Helier
- It meets the must-haves you gave us.
- See its photos and tell us what you think: https://www.hamptonestatesjersey.com/presentation#TOKEN-FOR-THE-TEST

This link is private to you: please do not share it. If you would like to view the property, or it is not right for you, simply answer on that page or reply to this email. Reply too if you would rather not receive properties by email.

Kind regards,
Hampton Estates
42 Bath Street, St Helier, Jersey JE2 4ST
```

### Una casa con un requisito sin confirmar y una preferencia que no cumple

Asunto: `A property confirmed available for your search with Hampton Estates`

```text
Hello,

We have chosen a property for your search with Hampton Estates and checked that it is still available:

Example three-bedroom house
- Price: £750,000
- Bedrooms: 3
- Parish: St Brelade
- Not confirmed yet: Parking.
- A preference it does not meet: Outdoor.
- See its photos and tell us what you think: https://www.hamptonestatesjersey.com/presentation#TOKEN-FOR-THE-TEST

This link is private to you: please do not share it. If you would like to view the property, or it is not right for you, simply answer on that page or reply to this email. Reply too if you would rather not receive properties by email.

Kind regards,
Hampton Estates
42 Bath Street, St Helier, Jersey JE2 4ST
```
