import type { Metadata } from 'next';
import { IBM_Plex_Sans, Silkscreen, Space_Mono } from 'next/font/google';
import 'leaflet/dist/leaflet.css';
import './globals.css';

const ibmPlexSans = IBM_Plex_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex'
});

const spaceMono = Space_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-space-mono'
});

const silkscreen = Silkscreen({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-silkscreen'
});

export const metadata: Metadata = {
  title: 'Limit — Stop sneaking back to places you banned',
  description:
    'Block temptation spots on your map. Get a phone call that talks you out of going in when you get too close.'
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${ibmPlexSans.variable} ${spaceMono.variable} ${silkscreen.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}
