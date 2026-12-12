import type { Metadata, Viewport } from "next";
import { Geist } from "next/font/google";
import "./globals.css";

const geist = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "FoundIt! — launch your business from your phone",
  description: "Tell FoundIt your idea. It writes your plan and builds your booking website, logins and database for you.",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "FoundIt!", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geist.variable} h-full antialiased`}>
      <body className="min-h-full bg-stone-50 text-stone-900 font-sans">
        <div className="mx-auto flex min-h-dvh max-w-md flex-col">{children}</div>
      </body>
    </html>
  );
}
