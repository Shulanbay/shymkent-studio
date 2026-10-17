// The real root layouts with <html> are app/[lang]/layout.tsx (public site, one
// per language) and app/admin/layout.tsx (CRM). This pass-through root lets
// Next.js render the not-found page of the language on the server.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children;
}
