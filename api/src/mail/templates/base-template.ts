export const BRAND_NAME = 'Music Finance Pro';

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

export interface BaseContent {
  subject: string;
  title: string;
  paragraphs: string[];
  button?: { text: string; url: string };
  /** Texto chico bajo el botón (ej. "si no lo pediste, ignora este correo"). */
  note?: string;
  /** Por qué le llega el correo; por defecto, que se pidió desde la plataforma. */
  footerReason?: string;
}

export interface BrandOptions {
  /** URL pública y absoluta del logo; sin ella el encabezado va en texto. */
  logoUrl?: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Identidad de Music Finance (`docs/marca.md`): negro y grises del manual,
 * franja negra con el logo en negativo y botón de cápsula, como el sitio.
 * Sin fuentes web (el cliente de correo las pediría a un tercero con la IP
 * del destinatario): cada lista prueba la fuente del sitio, la del manual y
 * termina en Arial.
 */
const COLOR = {
  black: '#000000',
  ink: '#231F20',
  body: '#403F41',
  muted: '#58595B',
  line: '#E6E7E8',
  bars: '#E6E7E8',
  canvas: '#F5F5F5',
  white: '#FFFFFF',
  onBlackMuted: '#BBBDC0',
} as const;
const TEXT_FONT =
  "Questrial,'Century Gothic',CenturyGothic,AppleGothic,Arial,Helvetica,sans-serif";
const DISPLAY_FONT =
  "Quicksand,'Century Gothic',CenturyGothic,AppleGothic,Arial,Helvetica,sans-serif";

/** Alturas de las barras de ecualizador del pie (elemento gráfico del manual). */
const EQ_BARS = [
  10, 16, 8, 14, 22, 12, 18, 9, 15, 24, 11, 17, 8, 13, 20, 10, 16, 22, 12, 9,
  18, 14, 24, 11,
];

function eqBarsHtml(): string {
  const cells = EQ_BARS.map(
    (h) =>
      `<td valign="bottom" style="padding:0 2px;"><div style="width:6px;height:${h}px;background:${COLOR.bars};border-radius:3px 3px 0 0;font-size:0;line-height:0;">&nbsp;</div></td>`,
  ).join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="height:24px;" aria-hidden="true"><tr>${cells}</tr></table>`;
}

/**
 * Plantilla común de todos los correos: franja con logo, cuerpo y pie.
 * HTML de tablas con estilos en línea porque es lo único que respetan
 * todos los clientes de correo. Todo lo variable pasa por `escapeHtml`.
 */
export function renderBaseTemplate(
  content: BaseContent,
  brand: BrandOptions = {},
): RenderedEmail {
  const logo = brand.logoUrl
    ? `<img src="${escapeHtml(brand.logoUrl)}" alt="${BRAND_NAME}" height="40" style="display:block;border:0;height:40px;width:auto;">`
    : `<span style="font-family:${DISPLAY_FONT};font-size:18px;color:${COLOR.white};">${BRAND_NAME}</span>`;
  const header = `<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td valign="middle">${logo}</td>
<td valign="middle" style="padding:0 14px;"><div style="width:1px;height:28px;background:${COLOR.onBlackMuted};font-size:0;line-height:0;">&nbsp;</div></td>
<td valign="middle" style="font-family:${DISPLAY_FONT};font-size:15px;letter-spacing:3px;color:${COLOR.white};">SCORE</td>
</tr></table>`;

  const paragraphsHtml = content.paragraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:16px;line-height:24px;color:${COLOR.body};">${escapeHtml(p)}</p>`,
    )
    .join('');

  const buttonHtml = content.button
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:999px;background:${COLOR.black};">
<a href="${escapeHtml(content.button.url)}" style="display:inline-block;padding:14px 28px;border-radius:999px;font-family:${TEXT_FONT};font-size:16px;color:${COLOR.white};text-decoration:none;">${escapeHtml(content.button.text)}</a>
</td></tr></table>
<p style="margin:0 0 16px;font-size:13px;line-height:20px;color:${COLOR.muted};">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="${escapeHtml(content.button.url)}" style="color:${COLOR.ink};word-break:break-all;">${escapeHtml(content.button.url)}</a></p>`
    : '';

  const noteHtml = content.note
    ? `<p style="margin:0;font-size:13px;line-height:20px;color:${COLOR.muted};">${escapeHtml(content.note)}</p>`
    : '';

  const html = `<!doctype html>
<html lang="es">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"><title>${escapeHtml(content.subject)}</title></head>
<body style="margin:0;padding:0;background:${COLOR.canvas};font-family:${TEXT_FONT};">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.canvas};padding:24px 12px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${COLOR.white};border-radius:16px;overflow:hidden;">
<tr><td style="padding:20px 32px;background:${COLOR.black};">${header}</td></tr>
<tr><td style="padding:32px;font-family:${TEXT_FONT};">
<h1 style="margin:0 0 16px;font-family:${DISPLAY_FONT};font-size:24px;line-height:32px;font-weight:500;color:${COLOR.ink};">${escapeHtml(content.title)}</h1>
${paragraphsHtml}${buttonHtml}${noteHtml}
</td></tr>
<tr><td style="padding:0 32px;">${eqBarsHtml()}</td></tr>
<tr><td style="padding:16px 32px 24px;border-top:1px solid ${COLOR.line};font-family:${TEXT_FONT};font-size:12px;line-height:18px;color:${COLOR.muted};">
${BRAND_NAME} · SCORE<br>${escapeHtml(content.footerReason ?? 'Recibes este correo porque se solicitó desde la plataforma SCORE.')} Si respondes, le llega al equipo de ${BRAND_NAME}.
</td></tr>
</table>
</td></tr></table>
</body>
</html>`;

  const text = [
    content.title,
    '',
    ...content.paragraphs.flatMap((p) => [p, '']),
    ...(content.button
      ? [`${content.button.text}: ${content.button.url}`, '']
      : []),
    ...(content.note ? [content.note, ''] : []),
    '--',
    `${BRAND_NAME} · SCORE`,
  ].join('\n');

  return { subject: content.subject, html, text };
}
