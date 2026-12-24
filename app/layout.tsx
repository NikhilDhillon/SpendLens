import type { Metadata } from "next";
import { Figtree, Fredoka } from "next/font/google";
import { headers } from "next/headers";
import "./globals.css";

const display = Fredoka({
  variable: "--font-display",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
});

const body = Figtree({
  variable: "--font-body",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host");
  const protocol =
    requestHeaders.get("x-forwarded-proto") ??
    (host?.startsWith("localhost") ? "http" : "https");
  const origin = host ? `${protocol}://${host}` : "http://localhost:3000";
  const description =
    "A unified view of your accounts, spending, and AI-powered financial insights.";

  return {
    title: {
      default: "SpendLens — See your money clearly",
      template: "%s · SpendLens",
    },
    description,
    openGraph: {
      title: "SpendLens — See your money clearly",
      description,
      type: "website",
      images: [
        {
          url: `${origin}/og.png`,
          width: 1200,
          height: 630,
          alt: "SpendLens personal finance dashboard",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: "SpendLens — See your money clearly",
      description,
      images: [`${origin}/og.png`],
    },
  };
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${display.variable} ${body.variable} antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
