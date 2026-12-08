# AGE-16 · El correo que recibe el cliente

Este archivo lo escribe la prueba `tests/server/age-16-accept-email.test.mjs` desde la plantilla real (`server/accept-email.js`), con casas inventadas. Si la plantilla cambia y este archivo no, la prueba falla. Para escribirlo de nuevo: `AGE16_WRITE_CORREO=1 node --test tests/server/age-16-accept-email.test.mjs`.

- Sale 10 minutos después del último «Accept» de ese cliente, por la misma cola que el resto del correo de la app. Deshacer el «Accept» en ese tiempo saca la casa del correo; si no queda ninguna, el correo no sale.
- Un correo por cliente y tanda, solo texto y en inglés: sin fotos, sin notas internas, sin datos de contacto de anunciantes ni datos de otros clientes.
- Cada casa se decide otra vez en el momento de enviar: sigue aceptada, sigue en la web y no se le envió antes a ese cliente.
- Lo que falta por confirmar se dice como sin confirmar, nunca como cumplido. Una casa que incumple un requisito obligatorio no se envía sola: queda una tarea en el Inbox.

## Una casa

Asunto: `A property for your search with Hampton Estates`

```text
Hello,

We have chosen a property for your search with Hampton Estates:

Example two-bedroom apartment
- Price: £1,800 a month
- Bedrooms: 2
- Parish: St Helier
- It meets the must-haves you gave us.
- See it here: https://www.hamptonestatesjersey.com/p/HE-R000

If you would like to view it, or it is not right for you, simply reply to this email. Reply too if you would rather not receive properties by email.

Kind regards,
Hampton Estates
42 Bath Street, St Helier, Jersey JE2 4ST
```

## Varias casas en la misma tanda

La segunda tiene un requisito obligatorio sin confirmar y una preferencia que no cumple.

Asunto: `2 properties for your search with Hampton Estates`

```text
Hello,

We have chosen 2 properties for your search with Hampton Estates:

Example two-bedroom apartment
- Price: £1,800 a month
- Bedrooms: 2
- Parish: St Helier
- It meets the must-haves you gave us.
- See it here: https://www.hamptonestatesjersey.com/p/HE-R000

Example three-bedroom house
- Price: £750,000
- Bedrooms: 3
- Parish: St Brelade
- Not confirmed yet: Parking.
- A preference it does not meet: Outdoor.
- See it here: https://www.hamptonestatesjersey.com/p/HE-S000

If you would like to view any of them, or they are not right for you, simply reply to this email. Reply too if you would rather not receive properties by email.

Kind regards,
Hampton Estates
42 Bath Street, St Helier, Jersey JE2 4ST
```
