import type { Metadata, Viewport } from "next";
import { Quicksand, Questrial } from "next/font/google";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { AntdProvider } from "@/components/antd-provider";
import { BRAND } from "@/lib/theme";
import "./globals.css";

// Una página estática no puede llevar el nonce de la CSP (`proxy.ts`): sus
// scripts quedarían bloqueados.
export const dynamic = "force-dynamic";

// Las mismas fuentes del sitio público y de la app del diagnóstico (ver
// `docs/marca.md`). `next/font` las sirve desde el panel: sin pedidos a Google.
const displayFont = Quicksand({
  variable: "--font-quicksand",
  subsets: ["latin"],
});
const textFont = Questrial({
  variable: "--font-questrial",
  subsets: ["latin"],
  weight: "400",
});

export const viewport: Viewport = { themeColor: BRAND.black };

export const metadata: Metadata = {
  title: "SCORE — Panel",
  description: "Panel interno de revisión SCORE (Music Finance Pro)",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${displayFont.variable} ${textFont.variable}`}>
      <body>
        <AntdRegistry>
          <AntdProvider>{children}</AntdProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
