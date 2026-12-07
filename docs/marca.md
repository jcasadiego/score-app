# Identidad visual de SCORE (épica PF-99)

Todo lo que ve un usuario de SCORE (app del diagnóstico, panel, correos y PDF
del informe) sigue el **manual de identidad de Music Finance** (PDF de 11
páginas, 2021) y el **sitio público aprobado** (`score-sitio/version-c`), del
que la app del diagnóstico es la continuación. Decisiones de José del
2026-12-07, anotadas en PF-99.

## Logo

| Archivo | Uso |
|---|---|
| `logo.svg` | Positivo (isotipo en grises degradados y texto negro), sobre fondos claros |
| `logo-negative.svg` | Negativo (texto blanco y degradado invertido), sobre fondos oscuros |
| `email-logo.png` | Negativo en PNG a 2x (80 px de alto) para la franja negra de los correos |
| `app/icon.svg`, `apple-icon.png`, `favicon.ico` | Isotipo en negativo sobre un cuadrado negro redondeado, como el ícono de app del manual |

- Los SVG salen del vector original (`LOGO MUSIC FINANCE.ai`) con los grises
  exactos del manual; no se redibujaron.
- **Usos correctos (manual, p. 5):** isotipo a la izquierda y texto a la
  derecha en dos líneas, o texto en una línea debajo del isotipo.
- **No se permite:** isotipo a la derecha, texto en dos líneas debajo del
  isotipo, logo en colores, deformarlo o cambiarle la proporción.
- **Área de reserva:** una unidad "x" (el ancho de una columna de la retícula,
  p. 2) libre alrededor.
- **Tamaño mínimo en pantalla (propio, el manual no lo fija):** 40 px de alto
  para el logo completo; por debajo, usar solo el isotipo.

## Paleta

El manual solo define negro y una escala de grises (p. 7); **no hay color de
acento**. El sitio tampoco lo usa (acentos `#A7A9AC` y `#FFFFFF`).

| Gris del manual | Hex | Uso en SCORE |
|---|---|---|
| Negro 100 % | `#000000` | Botón principal en fondo claro, menú del panel, franja de los correos |
| 90 % | `#231F20` | Texto principal en fondo claro |
| 80 % | `#403F41` | Estado "hover" del botón negro |
| 70 % | `#58595B` | Texto secundario en fondo claro (7:1) |
| 60 % | `#6D6E70` | Bordes de campos (≥3:1 en claro y en oscuro) |
| 50 % | `#808285` | Bordes y líneas; **no** para texto pequeño en claro (3.9:1) |
| 40–20 % | `#939598` `#A7A9AC` `#BBBDC0` | Texto secundario **solo sobre oscuro**; líneas y decoración en claro |

Tema oscuro (diagnóstico y pantallas de entrada del panel), tomado del sitio:
fondo `#050505`, tarjetas con degradado `#151515` → `#0A0A0A`, texto
`#F5F5F5`, texto secundario `#B5B7BA` (9:1).

**Colores de estado:** error, éxito y aviso no son de marca, pero se mantienen
porque avisan (WCAG 1.4.1 pide no depender solo del color, y quitarlos empeora
la lectura). En oscuro, error `#FDA4AF` (el del sitio) y éxito `#86EFAC`. El
manual prohíbe el **logo** en color, no los avisos.

Todos los pares de texto y fondo cumplen WCAG 2.2 AA (4.5:1; 3:1 los bordes de
los campos).

## Tipografía

| Manual | En SCORE (y en el sitio) | Uso |
|---|---|---|
| Cocogoose Pro Thin (principal) | **Quicksand** (OFL) | Títulos, en peso 300–500 |
| Century Gothic (comunicaciones) | **Questrial** (OFL) | Textos |

- Las fuentes del manual son comerciales y no hay licencia web: se usan los
  mismos sustitutos libres que el sitio.
- Las apps las cargan con `next/font`, que las sirve desde el propio dominio
  (CSP `font-src 'self'`, sin pedidos a Google).
- En los correos no se cargan fuentes web (el cliente de correo haría el pedido
  a un tercero con la IP del destinatario): la lista prueba Questrial, Century
  Gothic y termina en Arial.

## Elementos gráficos

Del manual (p. 8), en los PNG blancos y transparentes del sitio:
`bolt-pattern.png` (patrón de rayos), `eq.png` (barras de ecualizador) y
`music-lettering.png` ("MUSIC" con rayos). Siempre decorativos
(`aria-hidden`), tenues y sin animación con "reducir movimiento".

- Diagnóstico: franja de rayos a la izquierda en pantallas anchas y barras al
  pie, como el sitio.
- Panel: las mismas en las pantallas de entrada (login, 2FA y recuperación).

## Por pieza

| Pieza | Tema | Detalle |
|---|---|---|
| Diagnóstico (PF-100) | Oscuro, como el sitio | Tokens en `app/globals.css` |
| Panel (PF-101) | Entrada en oscuro; trabajo en claro | Tokens en `lib/theme.ts`. Menú lateral negro con logo en negativo; botones de cápsula. Etiquetas que solo informan en grises; las de estado conservan su color. El QR del segundo factor va siempre negro sobre blanco |
| Correos (PF-102) | Claro | Franja negra con el logo (`MAIL_LOGO_URL` → `email-logo.png` del diagnóstico; sin ella, nombre en texto), botón negro de cápsula, barras grises al pie. Claro porque Gmail y Outlook invierten o rompen los correos oscuros |
| PDF del informe (PF-102) | Claro, como la hoja membretada | Plantilla 2: logo arriba a la izquierda, Quicksand y Questrial incrustadas (`api/assets`), barras grises al pie. La plantilla 1 no cambia: las entregas anteriores se siguen descargando con la misma huella |

## Pendiente por licencia o por información del cliente

Lo que el manual pide o deja abierto y SCORE no puede aplicar todavía:

1. **Fuentes originales (Cocogoose Pro y Century Gothic):** sin licencia web ni
   de incrustación en PDF. Con la licencia, se cambian en un solo lugar por
   pieza.
2. **Valores oficiales de color:** el manual no trae códigos (ni HEX, RGB, CMYK
   ni Pantone); los grises se tomaron del vector del logo.
3. **Tamaño mínimo del logo:** el manual no lo fija; se usa el criterio propio
   de arriba.
4. **Colores de estado y reglas de interfaz:** el manual es de papelería e
   impresos; no cubre pantallas, botones, formularios, iconografía, fotografía
   ni tono. Se siguieron los patrones del sitio aprobado.
5. **Nombre de la marca:** el logo dice "Music Finance" y los textos dicen
   "Music Finance Pro". Se usa el logo tal cual hasta que el cliente diga si
   hay una versión con "Pro".
6. **Marca de SCORE:** no hay logotipo propio del producto; se escribe "SCORE"
   en Quicksand junto al logo de Music Finance.
7. **Elementos gráficos en vector:** solo hay PNG; el patrón y las barras del
   manual están incrustados en el PDF sin un archivo editable.
8. **Datos de contacto de la papelería:** el manual trae datos de ejemplo
   (teléfono `0000.000.00.00`, correo de Gmail, "dirección: venezuela"); no se
   usan en correos ni en el PDF hasta tener los reales.
