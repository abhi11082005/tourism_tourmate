import { useEffect } from 'react';
import { Compass, Map, Heart, Briefcase, UserCircle } from 'lucide-react';
import Footer from './Footer.jsx';
import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useTheme } from '../context/ThemeContext.jsx';
import ThemeToggle from './ThemeToggle.jsx';
import SnowEffect from './SnowEffect.jsx';
import SnowToggle from './SnowToggle.jsx';
import { isSnowSeason, useSnow } from '../hooks/useSnow.js';
import { prefersReducedMotion } from '../hooks/useMediaQuery.js';
import AccountMenu from './AccountMenu.jsx';
import LocationBanner from './LocationBanner.jsx';
import SaleAnnouncementBar from './sale/SaleAnnouncementBar.jsx';
import AssistantLauncher from './AsistantLauncher.jsx';

// Tour pages mount their own tour-scoped assistant; checkout and admin stay
// distraction-free (and the booking bar owns the bottom of the screen there).
const NO_CENTRAL_ASSISTANT = [/^\/tours\//, /^\/checkout\//, /^\/admin/];

/*
 * Mobile-first shell: a bottom tab bar on phones (thumb reach), a top bar from
 * `md` up. Both render from one nav array so they can never drift apart.
 *
 * Signing in adds a fifth tab (Dashboard) rather than replacing one, so the
 * shape of the app does not change under the user — and the desktop header swaps
 * the bare name for AccountMenu, which is where the dashboard sub-pages live.
 */

const GUEST_TABS = [
  { to: '/', label: 'Tours', icon: Compass, end: true },
  { to: '/explore', label: 'Explore', icon: Map },
  { to: '/dashboard/saved', label: 'Saved', icon: Heart },
  { to: '/dashboard/trips', label: 'Trips', icon: Briefcase },
];

// Appended for signed-in users only: RequireAuth would bounce a guest straight
// to /login, and a tab that always redirects is not a tab.
const DASHBOARD_TAB = { to: '/dashboard', label: 'Account', icon: UserCircle, end: true };

const topLink = ({ isActive }) =>
  `rounded-xl px-3 py-2 text-sm font-medium ${
    isActive
      ? 'bg-ink-800 text-sand-50 dark:bg-ink-700 '
      : 'hover:bg-sand-100 dark:hover:bg-ink-800'
  }`;

export default function Layout() {
  const { user, isGuest, isAdmin } = useAuth();
  const { pathname } = useLocation();
  const isExplore = pathname === '/explore';
  const showCentralAssistant = !isExplore && !NO_CENTRAL_ASSISTANT.some((re) => re.test(pathname));
  const { applyRemoteTheme } = useTheme(); 
  const savedTheme = user?.preferences?.theme;
  const snow = useSnow();
  // No snow on checkout/admin, out of season, or for people who asked for less motion.
  const snowAvailable =
    isSnowSeason() && !prefersReducedMotion() && !/^\/(checkout|admin)/.test(pathname);

  useEffect(() => {
    if (savedTheme) applyRemoteTheme(savedTheme);
  }, [savedTheme, applyRemoteTheme]);

  const tabs = isGuest ? GUEST_TABS : [...GUEST_TABS, DASHBOARD_TAB];

  return (
    <div className="flex min-h-dvh flex-col">
      {/* Live sale strip: renders nothing when there is no live campaign, and stays out
          of the homepage (hero), checkout and admin. */}
      <SaleAnnouncementBar />

      <header
        className="sticky top-0 z-20 border-b border-sand-100 bg-sand-50/95 backdrop-blur
                   dark:border-ink-700 dark:bg-ink-900"
      >
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 sm:gap-4">
          <Link to="/" className="text-lg font-black tracking-tight">
            Tour<span className="text-glow">Mate</span>
          </Link>

          <nav className="ml-auto hidden items-center gap-1 md:flex" aria-label="Main">
            {GUEST_TABS.map((t) => (
              <NavLink key={t.to} to={t.to} end={t.end} className={topLink}>
                {t.label}
              </NavLink>
            ))}
            {isAdmin && (
              <NavLink to="/admin" className={topLink}>
                Admin
              </NavLink>
            )}
          </nav>

          <div className="ml-auto flex items-center gap-2 md:ml-0">
            {snowAvailable && <SnowToggle enabled={snow.enabled} onToggle={snow.toggle} />}
            <ThemeToggle />
            {isGuest ? (
              <Link to="/login" className="btn-primary">
                Sign in
              </Link>
            ) : (
              <AccountMenu />
            )}
          </div>
        </div>


      </header>

      {!isExplore && <LocationBanner />}

      <main className={isExplore ? "mx-auto w-full max-w-[1800px] flex-1 px-2 pt-3 sm:px-4" : "mx-auto w-full max-w-6xl flex-1 px-4 pt-4"}>
        <Outlet />
      </main>

      {snowAvailable && snow.enabled && <SnowEffect />}

      {showCentralAssistant && <AssistantLauncher />}

      {!isExplore && <Footer />}

      {/* Bottom tab bar, phones only. pb-safe keeps it clear of the home bar. */}
      <nav
        className={`fixed inset-x-0 bottom-0 z-20 grid border-t border-sand-100 bg-white/95
                    backdrop-blur dark:border-ink-700 dark:bg-ink-900/95 md:hidden ${
                      isGuest ? 'grid-cols-4' : 'grid-cols-5'
                    }`}
        aria-label="Main"
      >
        {tabs.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            end={t.end}
            className={({ isActive }) =>
              `flex min-h-16 flex-col items-center justify-center gap-0.5 text-[11px] ${
                isActive
                  ? 'font-semibold text-ink-900 dark:text-sand-50'
                  : 'text-sand-500 dark:text-sand-400'
              }`
            }
          >
            <t.icon className="h-5 w-5" aria-hidden />
            {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}