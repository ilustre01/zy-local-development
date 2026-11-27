import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'ZY LOCAL — Tu mundo digital privado',
  description: 'Centro digital privado para administrar servicios, archivos y aplicaciones en tu red local con PHP y MariaDB.',
  applicationName: 'ZY LOCAL',
  keywords: ['ZY LOCAL', 'red local', 'servidor privado', 'PHP', 'MariaDB'],
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#080b12',
  width: 'device-width',
  initialScale: 1,
  userScalable: true,
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="es">
      <body className="antialiased">
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
