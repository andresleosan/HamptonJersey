# Work · Hampton Estates

## Recorrido de una propiedad
1. Entrar con la sesión de Staff. Elegir New property o una tarea concreta. Reutilizar el diseño, los permisos y la navegación de Hampton.
2. Cargar fotografías, elegir portada y orden, seleccionar categoría, operación y tipo e indicar ubicación, precio y dormitorios cuando correspondan. Añadir datos confirmados por voz o por escrito. Las observaciones de imagen se limitan a lo visible. Un campo vacío significa desconocido.
3. Elegir las entregas. Preparar las imágenes localmente y enviar a Hermes solo las vistas reducidas que necesite. Generar de una vez la ficha, el texto de escaparate y la publicación para redes. El empleado puede revisar cada texto, descargar los documentos y las fotos o continuar al editor.
4. Crear una sola ficha privada con los datos originales y las fotos elegidas, usando el contrato actual de Listings. Mantener desactivadas publicación y coincidencias mientras se revisa. Verificar precio, ubicación, clasificación, cobertura de fotos, campos de contenido y condiciones en el editor.
5. Al publicar desde el editor, usar el mismo generador de la web para metadatos, URL, datos estructurados y sitemap. Comprobar la URL publicada en Search Console. Indexación y posicionamiento dependen de Google.

## Operación y privacidad
- La sesión del personal controla el acceso. Cada trabajo pertenece a quien lo inicia. Aplicar límites por persona y tamaño, validación de entradas y caducidad. No registrar documentos, audio ni textos en logs.
- Un consumidor del VPS consulta una cola específica mediante HTTPS. La credencial de servicio no llega al cliente. Usar el proveedor configurado de Hermes sin memoria, herramientas ni ejecución de instrucciones de los adjuntos. El modelo nunca publica, contacta ni decide pagos.
- Guardar los originales en el navegador durante la edición. Procesar localmente los archivos y conservar solo la entrada necesaria hasta terminar. Distinguir fallo, espera y resultado. Controlar reintentos para evitar duplicados.
- Mantener los cambios del VPS separados de las demás tareas. Dejar instrucciones para detener el consumidor y revertir el despliegue.

## Orden de trabajo y aceptación
Construir primero el panel, los generadores, las rutas privadas, el consumidor y la integración de catálogo. Después validar los contratos del servidor, ejemplos sintéticos con el modelo y el dictado reales, formatos descargados, flujo completo en el navegador, diseño móvil, aislamiento de usuarios y regresiones del repositorio. Usar datos ficticios en el entorno de ensayo. Comprobar versión desplegada y accesos sin publicar inmuebles de prueba, enviar mensajes o alterar expedientes reales.

## Mapa de las 22 tareas y de los encargos de oficina

| Área | Entrada y entrega | Dónde |
| --- | --- | --- |
| Identidad | Estilo del panel para la web, azul Hampton #2B6CA3 en impresos | Común |
| Fotografía | Imágenes, PDF y Word. Extraer fotos, corregir luz y color, ampliar, ordenar, descargar ZIP y preparar anexo | Work |
| Tours | Registro y revisión de recorridos | Tours del panel |
| Comercialización | Ficha completa, anuncio para redes, folleto A4 de 1, 2, 4 o 6 páginas, ficha web y revisión | Work y Listings |
| Oficina | Manuscritos, correo, mensajes, dictado, cartas, avisos de puerta y respuestas breves | Work |
| Mercado | Directorio, inventario, solicitantes, coincidencias, disponibilidad y visitas | Accesos a las pantallas actuales |
| Administración | Contrato basado en texto facilitado, informe de estado, valoración con importes aportados, factura, estado de cuenta y revisión de requisitos a partir de fuentes aportadas | Work y contabilidad del panel |

El inventario procede de la conversación sobre las 22 skills y de los pedidos del proyecto. Reproducimos los procedimientos disponibles. El contrato y las consultas sobre requisitos quedan como borradores para revisión profesional y requieren el material de referencia. Los importes se calculan con los valores escritos por la persona. Las herramientas de oficina no sustituyen el libro contable.

## Guía del equipo

1. Abrir Staff → Work → New property. La interfaz sigue el inglés de Staff. Escribir solo la zona pública. Elegir la parroquia oficial cuando se conozca. Un alquiler residencial se introduce como renta mensual. Para las ventas internacionales, elegir país y moneda.
2. Seleccionar fotos o una carpeta. La estrella elige la portada. Las flechas cambian el orden. Comprobar el encuadre y la iluminación en las imágenes procesadas. «Keep colours» conserva los colores, aunque la salida se vuelve a codificar a JPEG. El límite es 16 megapíxeles y 6000 píxeles de lado. La ampliación por interpolación y el ajuste tonal no añaden ni eliminan objetos.
3. Escribir las características o pulsar Dictate notes y detener la grabación. Revisar lo transcrito. Los importes y habitaciones se toman de los campos de la ficha. Evitar entregar instrucciones contradictorias o datos privados de clientes.
4. Seleccionar entregas y pulsar Prepare property pack. Revisar y corregir los textos. Download property pack incluye los resultados seleccionados. El folleto coloca hasta cuatro fotos por hoja en el orden elegido. Los textos y archivos del formulario no se recuperan al cerrar la pestaña.
5. Preview Google listing usa el generador del sitio. Save private listing transfiere la información a Listings. Revisar allí la portada, las incidencias de carga, la clasificación y los permisos. Publicar y activar las coincidencias son decisiones del equipo.
6. Para una factura usar Invoice, introducir los conceptos o adjuntar la fuente y pulsar Fill from source with Hermes. Revisar los datos y el total. La referencia visual queda fuera de la factura. Para transcripción literal usar Extract text. Para una carta ya redactada usar Use my exact text.

## Operación técnica

El panel requiere sesión de Staff. La ruta /api/admin/work acepta tres trabajos simultáneos y hasta 45 solicitudes por persona cada media hora. Admite hasta 12 páginas en una lectura y seis vistas reducidas en cada encargo de marketing. Una nota de voz dura hasta 90 segundos o 4,4 MB. Un trabajo no comparte memoria ni historial con el siguiente. El consumidor invoca el cliente de inferencia del perfil de Hermes y su servicio de voz. No envía archivos a un chat interactivo.

Aplicar exclusivamente la migración aditiva 0138 y configurar HERMES_WORK_KEY en Pages con el mismo secreto que WORK_KEY_FILE en el servicio. La unidad hampton-work.service utiliza work_service.py y work_inference.py del mismo directorio. Los secretos quedan fuera de Git y del proceso de inferencia. El servicio consulta /api/hermes/work/next y devuelve resultados a /api/hermes/work/finish. Un trabajo se reclama una vez. La aplicación quita la entrada de R2 al recibir el resultado. Los resultados dejan de estar disponibles a los 30 minutos y el consumidor en marcha limpia filas y entradas caducadas. Una parada aplaza la limpieza física. El acceso se marca desconectado si no llega una consulta en 90 segundos.

Comprobar el estado de la unidad con systemctl is-active hampton-work y la etiqueta de conexión en Work. Ante un problema, detener únicamente hampton-work.service y restaurar la versión anterior de Pages. No retirar tablas ni repetir un alta cuyo resultado sea incierto. Verificar primero en Listings.

Pruebas específicas con node --test tests/server/work.test.mjs y E2E_PRODUCTION_READONLY=0 E2E_SCRIPT=tests/work.e2e.cjs npm run test:e2e:isolated. El recorrido aislado usa datos ficticios y una respuesta fija para el modelo. Repetir con HAMPTON_E2E_BROWSER=webkit. Verificar aparte inferencia, transcripción y OCR con material sintético en el VPS.
