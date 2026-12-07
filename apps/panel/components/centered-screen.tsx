"use client";

import type { ReactNode } from "react";
import { ConfigProvider, theme } from "antd";
import { authTheme, BRAND } from "@/lib/theme";

/**
 * Contenedor de las pantallas públicas (login, segundo factor y
 * recuperación): el tema oscuro del sitio público, con el logo, la franja de
 * rayos y las barras de ecualizador del manual de identidad.
 */
export function CenteredScreen({ children }: { children: ReactNode }) {
  return (
    <ConfigProvider theme={{ ...authTheme, algorithm: theme.darkAlgorithm }}>
      <div
        className="brand-night"
        style={{ background: BRAND.night, color: BRAND.nightInk }}
      >
        <div className="brand-boltband" aria-hidden="true" />
        <div className="brand-eq" aria-hidden="true" />
        <main
          style={{
            position: "relative",
            minHeight: "100vh",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 32,
            padding: "48px 24px 96px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático de marca */}
            <img
              src="/brand/logo-negative.svg"
              alt="Music Finance"
              width={97}
              height={48}
              style={{ height: 48, width: "auto" }}
            />
            <span
              aria-hidden="true"
              style={{ width: 1, height: 32, background: BRAND.gray60 }}
            />
            <span
              className="brand-display"
              style={{ fontSize: 18, fontWeight: 500, letterSpacing: "0.16em" }}
            >
              SCORE
            </span>
          </div>
          <div style={{ width: "100%", maxWidth: 400 }}>{children}</div>
        </main>
      </div>
    </ConfigProvider>
  );
}
