import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import * as api from "../api";
import { useCabinet } from "../context";
import { stampText } from "../format";
import { Icon } from "../icons";
import type { FeedItem } from "../types";

const POLL_MS = 60_000;
const BELL_SIZE = 5;
const MORE_SIZE = 50;

/** Лента уведомлений SAQ по БИН объекта: события всех систем, одна прочитанность.
 *  Если сервис уведомлений не подключён (503), колокольчик не показывается. */
export function NotificationBell() {
  const { t, lang, refresh: refreshCabinet } = useCabinet();
  const navigate = useNavigate();
  const [enabled, setEnabled] = useState(true);
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [items, setItems] = useState<FeedItem[]>([]);
  const [total, setTotal] = useState(0);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);

  const count = useCallback(async () => {
    try {
      setUnread((await api.notificationCount()).unread);
    } catch (e) {
      if (e instanceof api.ApiError && e.status === 503) setEnabled(false);
    }
  }, []);

  const load = useCallback(async (showMore: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const [c, page] = await Promise.all([api.notificationCount(), api.notificationFeed(showMore ? MORE_SIZE : BELL_SIZE, !showMore)]);
      setUnread(c.unread);
      setItems(page.results);
      setTotal(page.count ?? page.results.length);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    count();
    const timer = window.setInterval(() => !document.hidden && count(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [count, lang]);

  useEffect(() => {
    if (open) load(more);
  }, [open, more, load, lang]);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => root.current && !root.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!enabled) return null;

  async function choose(item: FeedItem) {
    if (!item.is_read) {
      try {
        await api.markNotification(item.id);
        setItems((rows) => rows.map((row) => (row.id === item.id ? { ...row, is_read: true } : row)));
        setUnread((n) => Math.max(0, n - 1));
      } catch (e) {
        setError((e as Error).message);
        return;
      }
    }
    let target: URL;
    try {
      target = new URL(item.target_url);
    } catch {
      return;
    }
    setOpen(false);
    if (target.origin === window.location.origin) {
      await refreshCabinet().catch(() => undefined);
      navigate(target.pathname + target.search);
    } else {
      window.location.assign(target.href);
    }
  }

  async function readAll() {
    setBusy(true);
    try {
      await api.markAllNotifications();
      setItems((rows) => rows.map((row) => ({ ...row, is_read: true })));
      setUnread(0);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bell" ref={root}>
      <button type="button" className="topbar-bell" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        title={t.notifications} aria-label={unread ? t.notificationsUnread(unread) : t.notifications}>
        <Icon name="bell" size={18} />
        {unread > 0 && <span className="topbar-bell-count">{unread > 99 ? "99+" : unread}</span>}
      </button>
      {open && (
        <section className="bell-panel" aria-label={t.notifications}>
          <header>
            <b>{t.notifications}</b>
            {unread > 0 && <span className="bell-chip">{t.fresh(unread)}</span>}
            <span className="bell-tools">
              <button type="button" className="iconbtn" title={t.refresh} aria-label={t.refresh} disabled={busy}
                onClick={() => load(more)}><Icon name="refresh" size={16} /></button>
              <button type="button" className="iconbtn" title={t.readAll} aria-label={t.readAll}
                disabled={busy || unread === 0} onClick={readAll}><Icon name="checks" size={16} /></button>
            </span>
          </header>
          <div className="bell-list">
            {error ? <p className="bell-empty">{t.notificationsUnavailable}</p>
              : !items.length ? <p className="bell-empty">{busy ? t.loading : t.noNotifications}</p>
              : items.map((item) => (
                <button key={item.id} type="button" className={"bell-item" + (item.is_read ? "" : " unread")}
                  onClick={() => choose(item)}>
                  <strong>{item.title}</strong>
                  <span>{item.message}</span>
                  <small>{item.sender} · {stampText(item.created_at, lang)}</small>
                </button>
              ))}
          </div>
          {!error && !more && total > items.length && (
            <button type="button" className="bell-more" onClick={() => setMore(true)}>{t.showAll}</button>
          )}
        </section>
      )}
    </div>
  );
}
