# SAP-12 · El correo de los 90 días, tal como sale

Este archivo se genera de la plantilla real (`ninetyEmail` en `server/ninety-days.js`). Una prueba falla si dejan de coincidir.

El texto es fijo y es el mismo para todos los clientes: no lleva nombre, ni datos de la búsqueda, ni enlaces, así que no hay ninguna parte variable que rellenar. Sale en texto sin formato desde el Gmail de Hampton. Al asunto se le añade al final una referencia entre corchetes, `[HE-OUT-…]`, como a todos los correos de la aplicación.

Dice «property» y no «home» porque también lo reciben las búsquedas comerciales.

## Asunto

```text
Your property search with Hampton Estates: are you still looking?
```

## Texto

```text
Hello,

Every 90 days we check that the property searches we hold are still up to date. Yours is still open with us, and we would like to make sure it is still right for you.

Please reply to this email with whichever applies:
- You are still looking and nothing has changed.
- You are still looking and something has changed: tell us what, so we can update your search.
- You have found a property: tell us, so we can close your search.

Until we hear from you, your search stays open and we carry on looking for properties that fit it.

Kind regards,
Hampton Estates
42 Bath Street, St Helier, Jersey JE2 4ST
```
