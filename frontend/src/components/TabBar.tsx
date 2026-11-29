import { NavLink, useLocation } from 'react-router-dom';
import { Icon, type IconName } from './Icon';

const TABS: { to: string; label: string; icon: IconName; match: (p: string) => boolean }[] = [
  { to: '/', label: 'Room', icon: 'room', match: (p) => p === '/' || p.startsWith('/rooms') || p.startsWith('/m/') || p.startsWith('/picks') },
  { to: '/loads', label: 'My loads', icon: 'timer', match: (p) => p.startsWith('/loads') },
  { to: '/account', label: 'Account', icon: 'user', match: (p) => p.startsWith('/account') },
];

export function TabBar() {
  const { pathname } = useLocation();
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.map((t) => {
        const active = t.match(pathname);
        return (
          <NavLink key={t.to} to={t.to} className={active ? 'on' : ''} aria-current={active ? 'page' : undefined} end>
            <span className="tabbar__icon">
              <Icon name={t.icon} size={22} />
            </span>
            {t.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
