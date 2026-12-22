import type { Metadata, Viewport } from "next";
import { Exo_2, Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import ServiceWorker from "@/components/ServiceWorker";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const exo = Exo_2({ subsets: ["latin"], weight: ["500", "600", "700"], variable: "--font-exo" });
const mono = JetBrains_Mono({ subsets: ["latin"], weight: ["400", "500", "600"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Nidaan · Coach maintenance and diagnostics · ICD Sabarmati",
  description:
    "Maintenance knowledge for LHB, ICF, Vande Bharat (chair car and sleeper), Amrit Bharat " +
    "and Vande Metro coaches — " +
    "fire safety, brakes, running gear, electrical, HVAC, interiors and shop schedules. " +
    "Voice and text, Hindi and English.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Nidaan",
  },
};

export const viewport: Viewport = {
  // Matches the --bg-base token in each theme.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6fa" },
    { media: "(prefers-color-scheme: dark)", color: "#050913" },
  ],
  width: "device-width",
  initialScale: 1,
  // Pinch-zoom stays available (WCAG 1.4.4). Technical tables and clause
  // numbers are exactly the content a user needs to zoom into on a phone.
  viewportFit: "cover",
};

// Applies the saved theme before first paint so there is no flash of the wrong
// palette. Kept tiny and dependency-free. Nidaan is dark ("Night cab") until the user
// picks light, or "system" to follow the OS setting.
const THEME_BOOTSTRAP = `(function(){var t;try{t=localStorage.getItem("cma.theme")}catch(e){}if(t!=="system"){document.documentElement.setAttribute("data-theme",t==="light"?"light":"dark")}})()`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${exo.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </head>
      <body className="min-h-[100dvh] bg-bg-base text-ink antialiased">
        {children}
        <ServiceWorker />
      </body>
    </html>
  );
}
