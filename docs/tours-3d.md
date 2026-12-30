# Tours 3D de propiedades

## Uso del panel

1. Abre **Properties → 3D tours**. Busca por referencia, título o zona. También puedes abrir directamente una propiedad y pulsar **Tour and specification**.
2. Comprueba la referencia. Pulsa **Add tour** o **Manage tour** y selecciona **Upload ZIP**, **Replace with ZIP** o **Choose folder**. También puedes arrastrar un ZIP.
3. Espera a que termine. Usa **Preview tour** para comprobar las habitaciones, la dirección y que las fotos sean aptas para publicación. El título procede del catálogo.
4. Pulsa **Save** en la ficha. Comprueba **3D tour** en la página pública. **Discard** conserva la versión anterior. **Remove from listing** seguido de **Save** desvincula el tour.

La lista sigue la regla ON_MARKET de Hampton (for_sale, to_let, lease, not_stated) y exige publicación, una foto pública y visibilidad en el catálogo. Un cambio de estado fuera de mercado bloquea también el acceso directo a los recursos. Cuando el inmueble vuelve al mercado se reactiva el tour que siga asociado.

## Formato del paquete

Una única carpeta, que puede estar dentro de otra, con tour.json, depth.bin, un modelo .sog (ZIP con meta.json y means_l.webp), fotos/001.jpg y views/001.jpg y los pares siguientes. Se admiten de 1 a 200 vistas consecutivas desde 1, hasta 4 plantas desde 0, 176 × 88 bytes de profundidad por vista, 16 MiB por JPEG, 512 MiB de modelo y 768 MiB de datos de imagen, profundidad y modelo en total. La estructura de cámaras y coordenadas es la de Piso-33-web. Otros visores o formatos requieren conversión.

El importador lee los datos de plano, orden y punto inicial de las constantes reconocidas de tour.js, sin ejecutar código del ZIP. En su ausencia usa los puntos del mapa y el orden del JSON. No copia el HTML, el código ni las bibliotecas del paquete. Los enlaces externos existentes siguen disponibles.

## Operación

El visor y sus licencias se sirven desde site/viewer. La API usa las sesiones del panel, DB y MEDIA existentes. El modelo viaja en partes de 16 MiB. Cada versión tiene un prefijo listing-tours/<id>/<revision>/ en R2. Solo se puede guardar una versión completa para el mismo identificador. La asociación utiliza listings.tour_url y el guardado normal con control de versión. No hay migraciones nuevas. Las versiones sustituidas, descartadas e incompletas permanecen almacenadas sin acceso público. Antes de habilitar la limpieza en producción conviene definir un plazo de conservación y verificar los enlaces activos y las copias de seguridad.

La compilación se ejecuta con npm ci y npm run build. Las pruebas específicas se ejecutan con node --test tests/server/listing-tours.test.mjs tests/tour-privacy.test.js. La demostración local utiliza datos ficticios y almacenamiento emulado. El lanzamiento en producción es un paso independiente.
