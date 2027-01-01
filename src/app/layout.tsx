import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Next, Geist_Mono, Limelight } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { ThemeProvider } from "next-themes";

// Everything people read. Drawn by the Braille Institute to keep letters easy to tell apart.
const reading = Atkinson_Hyperlegible_Next({
  variable: "--font-reading",
  subsets: ["latin"],
});

// The name in the header only, never for reading text.
const limelight = Limelight({
  variable: "--font-limelight",
  subsets: ["latin"],
  weight: "400",
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const viewport: Viewport = {
  themeColor: "#121214",
  colorScheme: "dark",
};

export const metadata: Metadata = {
  title: "Just Think - Lateral Thinking Puzzles",
  description: "AI-powered lateral thinking puzzles. Test your reasoning with dark, challenging riddles generated on demand.",
  keywords: ["lateral thinking", "puzzles", "riddles", "brain teasers", "AI", "mystery", "logic"],
  authors: [{ name: "Justin Park" }],
  openGraph: {
    title: "Just Think",
    description: "AI-powered lateral thinking puzzles",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${reading.variable} ${geistMono.variable} ${limelight.variable}`} style={{ colorScheme: "dark" }} suppressHydrationWarning>
      <body
        className="antialiased bg-background text-foreground"
        suppressHydrationWarning
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          forcedTheme="dark"
          disableTransitionOnChange
        >
          {children}
          <Toaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
