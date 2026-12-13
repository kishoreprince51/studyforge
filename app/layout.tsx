import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Studyforge — local course builder',
  description:
    'Turn YouTube videos and playlists into structured courses with lessons, notes, quizzes, a placement test and a daily study plan. Local-first, no accounts, no payments, no telemetry.',
  // YouTube stops embedded videos (error 153) without a valid Referer.
  // Sending only the origin keeps the page path private.
  referrer: 'strict-origin-when-cross-origin',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fcfcfa' },
    { media: '(prefers-color-scheme: dark)', color: '#0e1311' },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
