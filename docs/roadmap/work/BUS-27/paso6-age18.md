# BUS-27 · Paso 6 de AGE-18: la agencia de cada anuncio del lector

17-dic-2026. Plan de una página antes de construir, como pide la ficha. Origen: el paso 6 del [plan de AGE-18](../AGE-18/plan.md), que pasó a la `falta` de esta tarea.

## Qué pide

Que un match sobre una casa que trae el lector del mercado diga a quién llamar: la agencia del canal que la publica.

## Qué hay hoy

- Las casas del mercado no son fichas. Se emparejan aparte (BUS-01) y se ven en Market inventory con sus anuncios: la fuente y el enlace.
- Una persona puede unir un anuncio del mercado a una ficha de Hampton (BUS-07, `listing_market_links`). Desde entonces esa casa se empareja a través de la ficha.
- La pasada diaria de AGE-18 une una ficha con su agencia por el nombre que dan sus fotos. Una ficha unida a un anuncio del mercado no tiene esas fotos, así que se queda sin agencia.
- Cada agencia de Advertisers guarda su web en `channels`. Cada canal del mercado guarda sus hosts revisados.

## Propuesta

1. La misma pasada diaria de AGE-18 rellena también las fichas unidas a un anuncio del mercado. La agencia es la que tiene como web el host del canal del anuncio, y tiene que haber una sola.
2. Lleva las mismas guardas que AGE-18:
   - solo rellena huecos;
   - recuerda un enlace que alguien quitó y no lo vuelve a poner;
   - nunca toca las fichas de Hampton, un portal, un particular, un anunciante suprimido ni un nombre repetido.
3. Las casas del mercado sin ficha no cambian. Mostrar el contacto en Market inventory es otra tarea, cuando Luis la pida (fuera del plan de AGE-18).
4. Pruebas:
   - una ficha unida a un anuncio de Columbia recibe Columbia;
   - un host que comparten dos agencias no da ninguna;
   - un enlace quitado no vuelve;
   - una ficha de Hampton no se toca.

## La decisión que falta

Con AGE-17 encendido, una ficha con agencia hace que Accept envíe solo la consulta de disponibilidad a esa agencia. Este paso amplía, por tanto, a quién escribe la app por sí sola, como pasó con AGE-18, que Luis aceptó el 17-dic.

- **Recomendado:** que sí. Es la misma consulta, enviada a la oficina de la agencia que publica la casa.
- **Alternativa:** unir la agencia solo para verla, y que la consulta de esas fichas se envíe a mano.

Hasta que Luis responda, no se construye. La pregunta está en [COLA-LUIS](../../COLA-LUIS.md).
