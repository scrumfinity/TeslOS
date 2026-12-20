import "@fontsource-variable/inter";
import "./globals.css";
export const metadata = {
  title: "TeslOS",
  description: "Stremio, YouTube a vlastní videa na jedné obrazovce.",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="cs">
      <body>{children}</body>
    </html>
  );
}
