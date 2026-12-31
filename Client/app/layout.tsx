import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { Poppins } from "next/font/google";
import "./globals.css";
import { STORE_NAME } from "@/Helpers/store";
import { Analytics } from '@vercel/analytics/next';
import CookieConsent from '@/components/CookieConsent';
import ThemeToggle from '@/components/ThemeToggle';
import RefCapture from '@/components/RefCapture';
import AnalyticsTracker from '@/components/AnalyticsTracker';
import AnalyticsScripts from '@/components/AnalyticsScripts';
import MaintenanceGate from '@/components/MaintenanceGate';
import AiChatWidget from '@/components/AiChatWidget';
import DemoBanner from '@/components/DemoBanner';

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
  // Lets the store be installed to a phone home screen on iOS, which ignores most of the manifest.
  appleWebApp: { capable: true, title: STORE_NAME, statusBarStyle: 'default' },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Set per request by proxy.ts. Reading it also makes every page render per request, which a nonce requires.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const jar = await cookies();
  const demo = jar.has('demo') && jar.has('sessionhold');
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Sets the saved (or system) theme before the first paint, so a dark page never flashes white. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('theme');if(t=='dark'||(!t&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}" }} />
        <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.0.0-beta2/css/all.min.css" integrity="sha512-YWzhKL2whUzgiheMoBFwW8CKV4qpHQAEuvilg9FAn5VJUDwKZZxkJNuGM4XkWuk94WCrrwslk8yWNGmY1EduTA==" crossOrigin="anonymous" referrerPolicy="no-referrer"/>
      </head>
      <body className={poppins.className}>
        {/* First focusable element on the page: lets a keyboard user jump past the navigation. */}
        <a href="#main-content" className="skip-link">Skip to content</a>
        <RefCapture /><AnalyticsTracker /><AnalyticsScripts nonce={nonce} /><MaintenanceGate>{children}</MaintenanceGate><AiChatWidget /><CookieConsent /><ThemeToggle />{demo && <DemoBanner />}<Analytics /></body>
    </html>
  );
}
