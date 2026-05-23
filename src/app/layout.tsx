import './globals.css';
import { SessionProvider } from 'next-auth/react';

export const metadata = { title: 'SCADA Display' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased text-gray-900">
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
