// Set the language, global styles, app icon and page metadata for the whole portal.
import type { Metadata } from "next";
import "@fontsource-variable/inter/index.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Rivixa | Field workspace",
  description: "Daily field visits and call reporting for Rivixa Lifesciences.",
  icons: { icon: "/rivixa.svg" },
  // Keep the login page out of search results. Spring still checks every protected request.
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en-IN"><body>{children}</body></html>;
}
