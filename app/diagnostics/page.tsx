import { DbDiagnostics } from '@/components/db-diagnostics'

export const metadata = {
  title: 'Diagnóstico de base de datos | ZY LOCAL',
  description: 'Estado real de la conexión entre Next.js y SQLite local.',
  robots: { index: false, follow: false },
}

export default function DiagnosticsPage() {
  return <DbDiagnostics />
}
