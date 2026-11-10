import type { Metadata } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";
import { STORE_NAME } from "@/Helpers/store";
import CookieConsent from '@/components/CookieConsent';

// const inter = Inter({ subsets: ["latin"] });
// const roboto = Roboto({
//   weight: ['400', '700'],
//   style: ['normal', 'italic'],
//   subsets: ['latin'],
//   display: 'swap',
// })
const poppins = Poppins({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-poppins',
  weight: ['100', '200', '300', '400', '500', '600', '700', '800', '900']
});
export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_DOMAIN ?? 'http://localhost:3000'),
  title: { default: STORE_NAME, template: `%s | ${STORE_NAME}` },
  description: "Shop At Discount",
  openGraph: { siteName: STORE_NAME, type: 'website' },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta2/css/all.min.css" integrity="sha512-YWzhKL2whUzgiheMoBFwW8CKV4qpHQAEuvilg9FAn5VJUDwKZZxkJNuGM4XkWuk94WCrrwslk8yWNGmY1EduTA==" crossOrigin="anonymous" referrerPolicy="no-referrer"/>
      </head>
      <body className={poppins.className}>{children}<CookieConsent /></body>
    </html>
  );
}
