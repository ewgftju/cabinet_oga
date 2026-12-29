import { useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import * as api from "../api";
import { MAIN_MENU_URL } from "../config";
import { useCabinet } from "../context";
import { initials } from "../format";
import { Icon, type IconName } from "../icons";
import { LangSwitch } from "./LangSwitch";
import { NotificationBell } from "./NotificationBell";

const SIDEBAR_STORAGE_KEY = "saq.sidebar.expanded.v1";

function NavItem({ to, icon, label }: { to: string; icon: IconName; label: string }) {
  return (
    <NavLink to={to} className={({ isActive }) => (isActive ? "active" : "")} title={label}>
      <Icon name={icon} size={19} className="nav-icon" /><span>{label}</span>
    </NavLink>
  );
}

/** Оболочка SAQ: боковое меню и шапка — общие с ЭВГА (evga-platform, saq-theme.css). */
export function Shell({ title, subtitle, crumbCase, children }:
  { title: string; subtitle?: string; crumbCase: boolean; children: ReactNode }) {
  const { data, notify, t, lang, setLang } = useCabinet();
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const p = data.profile;

  function toggleSidebar() {
    const next = !expanded;
    setExpanded(next);
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
    } catch {
      // Хранилище недоступно — меню работает до перезагрузки.
    }
  }

  async function logout() {
    try {
      const { redirectTo } = await api.logout();
      window.location.assign(redirectTo);
    } catch (e) {
      notify((e as Error).message);
    }
  }

  const mark = lang === "kk" ? "МАО" : "ОГА";
  return (
    <div className="app-shell">
      <aside className={"saq-sidebar " + (expanded ? "expanded" : "collapsed")}>
        <div className="saq-brand-row">
          <a className="saq-brand" href={MAIN_MENU_URL} aria-label={t.mainMenu} title={t.mainMenu}>
            <img src="/saq-logo.png" alt="SAQ" width={256} height={256} draggable={false} />
            <span><strong>SAQ</strong><small>{t.brandSub}</small></span>
          </a>
          <button type="button" className="saq-sidebar-toggle" onClick={toggleSidebar}
            aria-label={expanded ? t.collapseMenu : t.expandMenu} title={expanded ? t.collapseMenu : t.expandMenu}
            aria-expanded={expanded} aria-controls="saq-navigation">
            <span aria-hidden="true">{expanded ? "‹" : "›"}</span>
          </button>
        </div>
        <nav className="saq-navigation" id="saq-navigation" aria-label={t.navAria}>
          <p className="saq-navigation-caption">{t.modules}</p>
          <section className="saq-module-group active">
            <Link className="saq-module-button" to="/checks" title={t.cabinet} aria-label={t.cabinet}>
              <span className="saq-module-mark" aria-hidden="true">{mark}</span>
              <span>{t.cabinet}</span>
              <b aria-hidden="true">⌃</b>
            </Link>
            <div className="saq-module-menu">
              <NavItem to="/checks" icon="folders" label={t.checks} />
              <NavItem to="/inbox" icon="inbox" label={t.inbox} />
              <NavItem to="/profile" icon="building" label={t.profile} />
            </div>
          </section>
        </nav>
      </aside>
      <header className="topbar">
        <div className="topbar-title">
          {crumbCase && (
            <button type="button" className="back-button" aria-label={t.backToChecks} title={t.backToChecks}
              onClick={() => navigate("/checks")}>←</button>
          )}
          <div>
            <span className="topbar-context">{t.cabinet}</span>
            <h1 title={title}>{title}</h1>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <div className="topbar-actions">
          <NotificationBell />
          <LangSwitch lang={lang} onChange={setLang} />
          <div className="user">
            <span>{p.actor}<small>{t.representative}</small></span>
            <strong aria-hidden="true">{initials(p.actor)}</strong>
          </div>
          <a className="saq-header-action saq-main-menu" href={MAIN_MENU_URL} title={t.mainMenu}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="2" width="4" height="4" rx=".5" />
              <rect x="10" y="2" width="4" height="4" rx=".5" />
              <rect x="2" y="10" width="4" height="4" rx=".5" />
              <rect x="10" y="10" width="4" height="4" rx=".5" />
            </svg>
            <span className="saq-header-action-label">{t.mainMenu}</span>
          </a>
          <button type="button" className="saq-header-action" onClick={logout}>{t.logout}</button>
        </div>
      </header>
      <main className="content" id="main-content" tabIndex={-1}>{children}</main>
    </div>
  );
}
