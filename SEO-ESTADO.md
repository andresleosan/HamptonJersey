# Estado SEO

Este repositorio es público. El estado del trabajo de SEO y GEO (planes, mediciones y pendientes) está en la carpeta
privada del servidor: `/root/hampton-seo/SEO-ESTADO.md`. Léelo ahí y actualízalo ahí.

Dónde está cada cosa en el código:

- Textos y registro de páginas: `server/content/` (una página = una entrada en `PAGES` y una Function de una línea).
- Título, descripción, JSON-LD, sitemap y robots: `server/seo.js`, `server/ld.js`, `server/listing-meta.js`.
- Marcado que comparten servidor y navegador: `site/pages.js`.
- Redirecciones: `site/_redirects`. Página 404: `site/404.html`.

Antes de cambiar un dato legal, fiscal o de precios se vuelve a leer su fuente oficial (`server/content/sources.js`).
`updated` solo cambia si se han vuelto a comprobar las fuentes de esa página.
