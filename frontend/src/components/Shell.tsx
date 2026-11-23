import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import * as api from "../api";
import { useCabinet } from "../context";
import { initials } from "../format";
import { Icon, type IconName } from "../icons";
import { LangSwitch } from "./LangSwitch";
import { NotificationBell } from "./NotificationBell";

function NavItem({ to, icon, label }: { to: string; icon: IconName; label: string }) {
  return (
    <NavLink to={to} className={({ isActive }) => "navlink" + (isActive ? " current" : "")}>
      <Icon name={icon} size={19} /><span>{label}</span>
    </NavLink>
  );
}

export function Shell({ title, crumbCase, children }: { title: string; crumbCase: boolean; children: ReactNode }) {
  const { data, notify, t, lang, setLang } = useCabinet();
  const [menuOpen, setMenuOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setMenuOpen(false), [location.pathname, location.search]);
  const p = data.profile;

  async function logout() {
    try {
      const { redirectTo } = await api.logout();
      window.location.assign(redirectTo);
    } catch (e) {
      notify((e as Error).message);
    }
  }

  return (
    <div className={"workspace" + (menuOpen ? " mobile-open" : "")}>
      <button type="button" className="scrim" aria-label={t.closeMenu} onClick={() => setMenuOpen(false)} />
      <aside className="sidebar">
        <Link className="brand" to="/checks" aria-label={t.brand}>
          <img src="/saq.svg" alt="" /><span><strong>SAQ</strong><small>Smart Audit Qazaqstan</small></span>
        </Link>
        <div className="module-name"><span className="modmark">{lang === "kk" ? "МАО" : "ОГА"}</span><b>{t.cabinet}</b></div>
        <nav aria-label={t.navAria}>
          <NavItem to="/checks" icon="folders" label={t.checks} />
          <NavItem to="/inbox" icon="inbox" label={t.inbox} />
          <NavItem to="/profile" icon="building" label={t.profile} />
        </nav>
      </aside>
      <div className="stage">
        <header className="topbar">
          <button type="button" className="iconbtn burger" aria-label={t.menu} onClick={() => setMenuOpen((v) => !v)}>
            <Icon name="menu" />
          </button>
          <div className="crumb">
            <span>{t.cabinet}</span><Icon name="next" size={12} />
            {crumbCase && <><Link to="/checks">{t.checks}</Link><Icon name="next" size={12} /></>}
            <strong>{title}</strong>
          </div>
          <div className="account-bar">
            <LangSwitch lang={lang} onChange={setLang} />
            <NotificationBell />
            <div className="account">
              <b className="avatar">{initials(p.actor)}</b>
              <span><strong>{p.actor}</strong><small>{t.representative}</small></span>
            </div>
            <button type="button" className="iconbtn" title={t.logout} aria-label={t.logout} onClick={logout}>
              <Icon name="logout" />
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>{children}</main>
      </div>
    </div>
  );
}
