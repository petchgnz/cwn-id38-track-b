import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'ShopSnap',
  description: 'ShopSnap automated product image review system',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th">
      <body className="min-h-screen bg-slate-50 pb-12 text-slate-900 antialiased">
        {children}
      </body>
    </html>
  );
}
