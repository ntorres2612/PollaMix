import type { Metadata, Viewport } from "next";

import "./globals.css";

import { PredictionProvider } from "@/context/PredictionContext";
import AccountFrame from "@/components/layout/AccountFrame";
import VisitorCurrency from "@/components/layout/VisitorCurrency";
import Footer from "@/components/layout/Footer";
import WhatsAppFloatingButton from "@/components/layout/WhatsAppFloatingButton";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: "Total Gol",
  description:
    "Total Gol - Pronósticos y resultados de fútbol",
  icons: {
    icon: [
      { url: "/icons/totalgol.png", type: "image/png", sizes: "512x512" },
    ],
    apple: "/icons/totalgol-apple.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className="h-full antialiased"
    >
      <body className="min-h-full">
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{if(/iPhone|iPod|Android.+Mobile|Windows Phone/i.test(navigator.userAgent))document.documentElement.classList.add('phone-app')}catch(e){}",
          }}
        />
        <VisitorCurrency>
          <PredictionProvider>
            <AccountFrame>
              {children}
              <Footer />
            </AccountFrame>
            <WhatsAppFloatingButton />
          </PredictionProvider>
        </VisitorCurrency>
      </body>
    </html>
  );
}