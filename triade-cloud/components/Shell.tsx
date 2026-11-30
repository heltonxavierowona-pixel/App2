'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon, TriadeMark } from './ui';

const NAV = [
  { href: '/studio', label: 'Studio', icon: '<path d="M4 5h16v11H4zM8 20h8M12 16v4"/>' },
  { href: '/projets', label: 'Projets', icon: '<path d="M3 7h6l2 2h10v10H3z"/>' },
  { href: '/cerveaux', label: 'Cerveaux', icon: '<circle cx="12" cy="5" r="2.5"/><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="M11 7.3 6.3 15.8M13 7.3l4.7 8.5M7.5 18h9"/>' },
  { href: '/connexions', label: 'Connexions', icon: '<path d="M9 15 15 9M7.5 11.5 5 14a3.5 3.5 0 0 0 5 5l2.5-2.5M16.5 12.5 19 10a3.5 3.5 0 0 0-5-5l-2.5 2.5"/>' },
  { href: '/historique', label: 'Historique', icon: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>' },
  { href: '/compte', label: 'Compte', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>' },
];

export default function Shell({ user, children }: { user: { name: string; email: string; avatar: string | null; plan: string }; children: React.ReactNode }) {
  const path = usePathname();
  const [dark, setDark] = useState(true);
  useEffect(() => {
    const t = document.documentElement.dataset.theme;
    setDark(t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
  }, []);
  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('triade:theme', JSON.stringify(next));
    } catch {
      /* stockage indisponible */
    }
    setDark(!dark);
  };

  return (
    <div className="app">
      <a className="skip-link" href="#main">Aller au contenu</a>
      <aside className="sidebar" aria-label="Navigation principale">
        <Link href="/studio" className="brand" style={{ textDecoration: 'none', color: 'inherit' }}>
          <TriadeMark />
          <div>
            <div className="brand-name">Triade</div>
            <div className="brand-sub">Studio</div>
          </div>
        </Link>
        <nav className="nav">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-current={path.startsWith(n.href) ? 'page' : undefined}>
              <svg viewBox="0 0 24 24" aria-hidden="true" dangerouslySetInnerHTML={{ __html: n.icon }} />
              <span>{n.label}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link href="/compte" className="user-chip project-chip" style={{ textDecoration: 'none', color: 'inherit' }}>
            {user.avatar ? <img src={user.avatar} alt="" /> : <span className="initial">{user.name.slice(0, 1).toUpperCase()}</span>}
            <span className="who">
              <b>{user.name}</b>
              <span>{user.plan === 'byok' ? 'Vos propres clés' : `Abonnement ${user.plan}`}</span>
            </span>
          </Link>
          <button className="icon-btn" type="button" onClick={toggleTheme} aria-label="Changer de thème" title="Thème clair / sombre">
            <Icon name={dark ? 'sun' : 'moon'} />
          </button>
        </div>
      </aside>
      <main id="main" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
