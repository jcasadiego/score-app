import type { ThemeConfig } from "antd";

/**
 * Tema único del panel. Todo color/radio/tipografía sale de aquí — nada
 * de hex sueltos en `style` — para ajustar la marca en un solo lugar.
 *
 * Identidad de Music Finance (`docs/marca.md`): solo negro y grises del
 * manual, con los patrones del sitio público (botones de cápsula, Quicksand en
 * títulos y Questrial en textos, cargadas en `app/layout.tsx`). Los colores de
 * estado (error, éxito, aviso) se quedan porque avisan.
 */
export const BRAND = {
  black: "#000000",
  ink: "#231F20",
  gray80: "#403F41",
  gray70: "#58595B",
  gray60: "#6D6E70",
  gray50: "#808285",
  gray20: "#BBBDC0",
  /** Gris claro del sitio público, para el "hover" del botón blanco. */
  gray10: "#E6E7E8",
  canvas: "#F5F5F5",
  white: "#FFFFFF",
  /** Tema oscuro del sitio, en las pantallas de entrada. */
  night: "#050505",
  nightSurface: "#111111",
  nightInk: "#F5F5F5",
  nightMuted: "#B5B7BA",
} as const;

const TEXT_FONT =
  'var(--font-questrial), system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

/** Botones de cápsula, como el sitio. */
const PILL = { borderRadius: 999, borderRadiusLG: 999, borderRadiusSM: 999 };

export const panelTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.black,
    colorInfo: BRAND.gray70,
    // Avisos informativos en gris claro, no en el gris medio derivado.
    colorInfoBg: BRAND.canvas,
    colorInfoBorder: BRAND.gray20,
    // 3.9:1 sobre blanco; antes era casi invisible (25 % de negro).
    colorTextPlaceholder: BRAND.gray50,
    colorLink: BRAND.ink,
    colorLinkHover: BRAND.gray70,
    colorLinkActive: BRAND.black,
    colorText: BRAND.ink,
    colorTextSecondary: BRAND.gray70,
    colorBgLayout: BRAND.canvas,
    borderRadius: 10,
    borderRadiusLG: 16,
    fontFamily: TEXT_FONT,
  },
  components: {
    Button: { ...PILL, primaryShadow: "none" },
    Layout: {
      siderBg: BRAND.black,
      headerBg: BRAND.white,
      headerPadding: "0 24px",
    },
    Menu: {
      darkItemBg: BRAND.black,
      darkItemColor: BRAND.gray20,
      darkItemHoverColor: BRAND.white,
      darkItemSelectedBg: BRAND.gray80,
      darkItemSelectedColor: BRAND.white,
      itemBorderRadius: 999,
    },
  },
};

/**
 * Pantallas de entrada (login, 2FA y recuperación): el tema oscuro del sitio
 * público, con el botón principal blanco y texto negro. El algoritmo oscuro de
 * antd lo agrega `components/centered-screen.tsx`: este archivo también lo
 * importan componentes de servidor, que no pueden leer valores de antd.
 */
export const authTheme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.white,
    colorInfo: BRAND.nightMuted,
    colorLink: BRAND.nightInk,
    colorLinkHover: BRAND.white,
    colorBgBase: BRAND.night,
    colorBgContainer: BRAND.nightSurface,
    colorText: BRAND.nightInk,
    colorTextSecondary: BRAND.nightMuted,
    colorTextDescription: BRAND.nightMuted,
    colorTextTertiary: BRAND.nightMuted,
    // 4.8:1 sobre la tarjeta oscura.
    colorTextPlaceholder: BRAND.gray50,
    // Bordes de los campos con 3:1 sobre la tarjeta (WCAG 1.4.11).
    colorBorder: BRAND.gray60,
    borderRadius: 14,
    borderRadiusLG: 28,
    fontFamily: TEXT_FONT,
  },
  components: {
    // El algoritmo oscuro aclara el primario: el botón va blanco puro, como el sitio.
    Button: {
      ...PILL,
      colorPrimary: BRAND.white,
      colorPrimaryHover: BRAND.gray10,
      colorPrimaryActive: BRAND.gray20,
      primaryColor: BRAND.black,
      primaryShadow: "none",
    },
  },
};

/** El QR del segundo factor va siempre negro sobre blanco para que lo lean las apps. */
export const QR_COLORS = { color: BRAND.black, bgColor: BRAND.white } as const;

/**
 * Etiquetas que solo informan (no avisan de un estado a atender): en grises,
 * como el manual. `strong` destaca, `neutral` acompaña.
 */
export const INFO_TAG_COLORS = {
  strong: BRAND.gray80,
  neutral: "default",
} as const;

/** Fondo del selector de datos de prueba y de su opción elegida. */
export const SEGMENT_COLORS = {
  track: BRAND.gray10,
  ink: BRAND.ink,
  active: BRAND.white,
} as const;

export const ROLE_LABELS: Record<string, string> = {
  ADMIN: "Aprobador",
  REVIEWER: "Revisor",
};
