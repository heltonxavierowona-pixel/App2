import Link from 'next/link';
import { TriadeMark } from '@/components/ui';

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <Link href="/" className="brand" style={{ textDecoration: 'none', color: 'inherit' }}>
          <TriadeMark />
          <div className="brand-name">Triade</div>
        </Link>
      </nav>
      <main className="view" style={{ maxWidth: 820 }}>
        <div className="card card-pad md">{children}</div>
      </main>
    </div>
  );
}
