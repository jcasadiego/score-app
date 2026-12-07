import type { Metadata, Viewport } from "next";
import { Quicksand, Questrial } from "next/font/google";
import "./globals.css";

// Una página estática no puede llevar el nonce de la CSP (`proxy.ts`): sus
// scripts quedarían bloqueados.
export const dynamic = "force-dynamic";

// Las mismas fuentes del sitio público: Quicksand en títulos y Questrial en
// textos (sustitutos libres de Cocogoose Pro y Century Gothic, ver
// `docs/marca.md`). `next/font` las sirve desde esta app: sin pedidos a Google.
const displayFont = Quicksand({
  variable: "--font-quicksand",
  subsets: ["latin"],
});
const textFont = Questrial({
  variable: "--font-questrial",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "Diagnóstico SCORE — Music Finance Pro",
  description: "Cuestionario de diagnóstico SCORE de Music Finance Pro",
  // Las páginas del cliente no se indexan.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#050505",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${displayFont.variable} ${textFont.variable} h-full antialiased`}
    >
      <body className="flex min-h-full flex-col">
        <div className="brand-boltband" aria-hidden="true" />
        <header className="border-b border-line">
          <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-4">
            {/* eslint-disable-next-line @next/next/no-img-element -- SVG estático de marca */}
            <img
              src="/brand/logo-negative.svg"
              alt="Music Finance"
              width={97}
              height={48}
              className="h-12 w-auto"
            />
            <span aria-hidden="true" className="h-8 w-px bg-line-strong" />
            <span className="font-display text-lg font-medium tracking-[0.16em]">
              SCORE
            </span>
          </div>
        </header>
        <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6 sm:py-10">
          {children}
        </div>
        <div className="brand-eq" aria-hidden="true" />
      </body>
    </html>
  );
}
