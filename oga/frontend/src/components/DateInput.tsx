import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { loadCalendarYears, sharedCalendar, type SharedCalendar } from "./calendar";

const MONTHS = [
  "Январь",
  "Февраль",
  "Март",
  "Апрель",
  "Май",
  "Июнь",
  "Июль",
  "Август",
  "Сентябрь",
  "Октябрь",
  "Ноябрь",
  "Декабрь",
];
const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const POPUP_HEIGHT = 360;

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (year: number, month: number, day: number) => `${year}-${pad(month + 1)}-${pad(day)}`;
/** Сегодня в формате yyyy-mm-dd (локальная дата). */
export const today = () => {
  const now = new Date();
  return iso(now.getFullYear(), now.getMonth(), now.getDate());
};
const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
/** «2026-10-07» → «07.10.2026». */
export const displayDate = (value: string) =>
  valid(value) ? value.slice(0, 10).split("-").reverse().join(".") : "";
/** «7.10.2026» → «2026-10-07»; undefined для невозможной даты. */
function parseDate(text: string): string | undefined {
  const match = text.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return;
  const [day, month, year] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])];
  const date = new Date(Date.UTC(year, month, day));
  if (date.getUTCMonth() !== month || date.getUTCDate() !== day) return;
  return iso(year, month, day);
}
/** Цифры, набранные вручную, получают точки: «07102026» → «07.10.2026». */
function maskTyped(text: string) {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join(".");
}

type View = "days" | "months" | "years";

const addDays = (value: string, days: number) => {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const shiftMonth = (cursor: string, delta: number) => {
  const year = Number(cursor.slice(0, 4)),
    month = Number(cursor.slice(5, 7)) - 1;
  const date = new Date(Date.UTC(year, month + delta, 1, 12));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  return iso(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    Math.min(Number(cursor.slice(8, 10)), last),
  );
};

/** Ставит календарь под полем (или над ним); закрывается кликом снаружи, прокруткой, ресайзом. */
function useCalendarPopup(open: boolean, setOpen: (open: boolean) => void) {
  const anchor = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ top: number; left: number }>();
  // Календарь живёт в верхнем слое браузера: поверх диалогов и не обрезается ими.
  useLayoutEffect(() => {
    if (!open || !anchor.current) return;
    const rect = anchor.current.getBoundingClientRect();
    const below = window.innerHeight - rect.bottom;
    setPlace({
      top: below < POPUP_HEIGHT && rect.top > below ? rect.top - POPUP_HEIGHT - 4 : rect.bottom + 4,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 316)),
    });
    const element = popup.current as (HTMLDivElement & { showPopover?: () => void }) | null;
    if (element?.showPopover && !element.matches(":popover-open")) element.showPopover();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!anchor.current?.contains(target) && !popup.current?.contains(target)) setOpen(false);
    };
    const away = () => setOpen(false);
    document.addEventListener("mousedown", close);
    window.addEventListener("resize", away);
    document.addEventListener("scroll", away, true);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("resize", away);
      document.removeEventListener("scroll", away, true);
    };
  }, [open, setOpen]);
  // Календарь выводится в открытое окно (всё вне модального <dialog> инертно) или в body — вне
  // стилей контейнера поля (например, общих стилей кнопок редактора маршрута).
  const host = () => anchor.current?.closest("dialog") ?? document.body;
  return { anchor, popup, place, host };
}

/** Стрелки двигают по дням, PageUp/PageDown — по месяцам. */
function moveCursor(
  event: KeyboardEvent<HTMLInputElement>,
  cursor: string,
  setCursor: (value: string) => void,
) {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
  if (step) setCursor(addDays(cursor, step));
  else if (event.key === "PageUp" || event.key === "PageDown")
    setCursor(shiftMonth(cursor, event.key === "PageUp" ? -1 : 1));
  else return;
  event.preventDefault();
}

function CalendarButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="date-input-icon"
      tabIndex={-1}
      disabled={disabled}
      aria-label="Открыть календарь"
      onClick={onClick}
    >
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
        <rect x="1.5" y="2.5" width="13" height="12" rx="2" fill="none" stroke="currentColor" />
        <path d="M1.5 6.5h13M5 1v3M11 1v3" stroke="currentColor" />
        <rect x="4" y="9" width="2" height="2" rx=".5" fill="currentColor" />
      </svg>
    </button>
  );
}

/**
 * Выходные общего производственного календаря (GET /api/calendar/, `daysOff` — их считает сервер)
 * для показанного года и соседних. Вызывается только открытым календарём (один запрос на страницу,
 * см. api/calendar.ts).
 */
function useDaysOff(year: number): Set<string> {
  const [calendar, setCalendar] = useState<SharedCalendar | undefined>(sharedCalendar);
  useEffect(() => {
    let alive = true;
    loadCalendarYears([year - 1, year, year + 1])
      .then((answer) => alive && setCalendar(answer))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [year]);
  if (!calendar) return new Set();
  return new Set([year - 1, year, year + 1].flatMap((y) => calendar.daysOff[String(y)] ?? []));
}

/** Сетки дней, месяцев и лет — общие для поля даты и поля периода. */
function CalendarPanel({
  id,
  popup,
  host,
  place,
  cursor,
  setCursor,
  view,
  setView,
  allowed,
  selected,
  dayClasses,
  onPick,
  onHover,
  hint,
  actions,
}: {
  id: string;
  popup: RefObject<HTMLDivElement | null>;
  host: Element;
  place?: { top: number; left: number };
  cursor: string;
  setCursor: (value: string) => void;
  view: View;
  setView: (view: View) => void;
  allowed: (date: string) => boolean;
  selected: (date: string) => boolean;
  dayClasses: (date: string) => (string | false)[];
  onPick: (date: string) => void;
  onHover?: (date?: string) => void;
  hint?: string;
  actions: ReactNode;
}) {
  const year = Number(cursor.slice(0, 4)),
    month = Number(cursor.slice(5, 7)) - 1;
  // Сетка с понедельника, с хвостом прошлого и началом следующего месяца.
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const start = new Date(Date.UTC(year, month, 1 - ((first + 6) % 7), 12));
  const cells = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
  const daysOff = useDaysOff(year);
  const now = today();
  const decade = Math.floor(year / 12) * 12;

  return createPortal(
    <div
      ref={popup}
      id={`${id}-calendar`}
      popover="manual"
      role="dialog"
      aria-label="Календарь"
      className="date-calendar"
      style={place ? { top: place.top, left: place.left } : { visibility: "hidden" }}
      onMouseDown={(event) => event.preventDefault()}
      // Внутри <label> клик по пустому месту передался бы полю ввода.
      onClick={(event) => event.stopPropagation()}
    >
      <div className="date-calendar-head">
        <button
          type="button"
          aria-label="Назад"
          onClick={() =>
            setCursor(
              view === "days"
                ? shiftMonth(cursor, -1)
                : iso(year - (view === "years" ? 12 : 1), month, 1),
            )
          }
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M10 3.5 5.5 8l4.5 4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
        <button
          type="button"
          className="date-calendar-title"
          onClick={() => setView(view === "days" ? "months" : "years")}
        >
          {view === "days"
            ? `${MONTHS[month]} ${year}`
            : view === "months"
              ? year
              : `${decade} — ${decade + 11}`}
        </button>
        <button
          type="button"
          aria-label="Вперёд"
          onClick={() =>
            setCursor(
              view === "days"
                ? shiftMonth(cursor, 1)
                : iso(year + (view === "years" ? 12 : 1), month, 1),
            )
          }
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path
              d="M6 3.5 10.5 8 6 12.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
      {hint && view === "days" && <p className="date-calendar-hint">{hint}</p>}
      {view === "days" && (
        <div className="date-calendar-grid" role="grid" onMouseLeave={() => onHover?.()}>
          {WEEKDAYS.map((day, index) => (
            <span key={day} className={`date-weekday ${index > 4 ? "weekend" : ""}`}>
              {day}
            </span>
          ))}
          {cells.map((date) => {
            const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
            const holiday = daysOff.has(date) && weekday !== 0 && weekday !== 6;
            const classes = [
              "date-day",
              date.slice(0, 7) !== cursor.slice(0, 7) && "outside",
              (weekday === 0 || weekday === 6) && "weekend",
              holiday && "holiday",
              date === now && "today",
              date === cursor && "focused",
              ...dayClasses(date),
            ]
              .filter(Boolean)
              .join(" ");
            return (
              <button
                type="button"
                key={date}
                className={classes}
                disabled={!allowed(date)}
                title={holiday ? "Праздничный день" : undefined}
                aria-selected={selected(date)}
                onMouseEnter={onHover && (() => onHover(date))}
                onClick={() => onPick(date)}
              >
                {Number(date.slice(8, 10))}
              </button>
            );
          })}
        </div>
      )}
      {view === "months" && (
        <div className="date-calendar-picks">
          {MONTHS.map((name, index) => (
            <button
              type="button"
              key={name}
              className={index === month ? "selected" : undefined}
              onClick={() => {
                setCursor(iso(year, index, 1));
                setView("days");
              }}
            >
              {name.slice(0, 3)}
            </button>
          ))}
        </div>
      )}
      {view === "years" && (
        <div className="date-calendar-picks">
          {Array.from({ length: 12 }, (_, index) => decade + index).map((item) => (
            <button
              type="button"
              key={item}
              className={item === year ? "selected" : undefined}
              onClick={() => {
                setCursor(iso(item, month, 1));
                setView("months");
              }}
            >
              {item}
            </button>
          ))}
        </div>
      )}
      <div className="date-calendar-foot">
        <span className="date-legend">
          <i /> праздники
        </span>
        <span className="date-calendar-actions">{actions}</span>
      </div>
    </div>,
    host,
  );
}

/**
 * Поле даты со своим календарём: отмечены выходные и праздники Казахстана, месяц и год выбираются
 * из сеток, под рукой «Сегодня» и «Очистить». Значение хранится как у нативного поля даты:
 * «YYYY-MM-DD» или пустая строка.
 */
export function DateInput({
  value,
  onChange,
  min,
  max,
  disabled,
  ariaLabel,
  placeholder = "Выберите дату",
}: {
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { anchor, popup, place, host } = useCalendarPopup(open, setOpen);
  const [text, setText] = useState(displayDate(value));
  const [view, setView] = useState<View>("days");
  const initial = valid(value) ? value : valid(min ?? "") ? min! : today();
  const [cursor, setCursor] = useState(initial);
  useEffect(() => setText(displayDate(value)), [value]);

  const allowed = (date: string) => (!min || date >= min) && (!max || date <= max);
  const commit = (date: string) => {
    if (!allowed(date)) return;
    onChange(date);
    setOpen(false);
  };
  const show = () => {
    if (disabled) return;
    setCursor(valid(value) ? value : valid(min ?? "") ? min! : today());
    setView("days");
    setOpen(true);
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const typed = parseDate(text);
      if (typed && typed !== value) commit(typed);
      else if (open && view === "days") commit(cursor);
      else show();
      return;
    }
    if (!open || view !== "days") {
      if (event.key === "ArrowDown") show();
      return;
    }
    moveCursor(event, cursor, setCursor);
  };
  const now = today();

  return (
    <div className={`date-input ${disabled ? "disabled" : ""}`} ref={anchor}>
      <input
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-calendar`}
        inputMode="numeric"
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onClick={show}
        onChange={(event) => {
          const next = maskTyped(event.target.value);
          setText(next);
          const typed = parseDate(next);
          if (typed && allowed(typed)) {
            onChange(typed);
            setCursor(typed);
          } else if (!next) onChange("");
        }}
        onBlur={() => setText(displayDate(value))}
        onKeyDown={keyDown}
      />
      <CalendarButton disabled={disabled} onClick={() => (open ? setOpen(false) : show())} />
      {open && (
        <CalendarPanel
          id={id}
          popup={popup}
          host={host()}
          place={place}
          cursor={cursor}
          setCursor={setCursor}
          view={view}
          setView={setView}
          allowed={allowed}
          selected={(date) => date === value}
          dayClasses={(date) => [date === value && "selected"]}
          onPick={commit}
          actions={
            <>
              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    setOpen(false);
                  }}
                >
                  Очистить
                </button>
              )}
              <button type="button" disabled={!allowed(now)} onClick={() => commit(now)}>
                Сегодня
              </button>
            </>
          }
        />
      )}
    </div>
  );
}

/** «2026-10-25T18:00» → «25.10.2026, 18:00». */
export const displayDateTime = (value: string) =>
  [
    displayDate(value.slice(0, 10)),
    /^\d{2}:\d{2}$/.test(value.slice(11, 16)) && value.slice(11, 16),
  ]
    .filter(Boolean)
    .join(", ");
/** Цифры, набранные вручную, получают двоеточие: «1830» → «18:30». */
const maskTime = (text: string) => {
  const digits = text.replace(/\D/g, "").slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
};
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
const HOURS = Array.from({ length: 24 }, (_, hour) => pad(hour));
const MINUTES = ["00", "15", "30", "45"];
const TIME_PRESETS = ["09:00", "12:00", "15:00", "18:00"];

/**
 * Поле времени в стиле календаря: часы открывают окно с быстрым выбором, сеткой часов (рабочие
 * выделены) и минутами; время можно и набрать.
 */
function TimeInput({
  value,
  onChange,
  disabled,
  ariaLabel,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { anchor, popup, place, host } = useCalendarPopup(open, setOpen);
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const [hour, minute] = validTime(value) ? value.split(":") : ["", ""];
  const pick = (next: string, close = true) => {
    onChange(next);
    if (close) setOpen(false);
  };
  return (
    <div className={`date-input time-field ${disabled ? "disabled" : ""}`} ref={anchor}>
      <input
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-time`}
        inputMode="numeric"
        placeholder="чч:мм"
        disabled={disabled}
        value={text}
        onClick={() => !disabled && setOpen(true)}
        onChange={(event) => {
          const next = maskTime(event.target.value);
          setText(next);
          if (validTime(next)) onChange(next);
        }}
        onBlur={() => setText(value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" || event.key === "Enter") setOpen(false);
        }}
      />
      <button
        type="button"
        className="date-input-icon"
        tabIndex={-1}
        disabled={disabled}
        aria-label="Выбрать время"
        onClick={() => setOpen(!open)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" />
          <path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" strokeLinecap="round" />
        </svg>
      </button>
      {open &&
        createPortal(
          <div
            ref={popup}
            id={`${id}-time`}
            popover="manual"
            role="dialog"
            aria-label="Время"
            className="date-calendar time-picker"
            style={place ? { top: place.top, left: place.left } : { visibility: "hidden" }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="time-picker-presets">
              {TIME_PRESETS.map((preset) => (
                <button
                  type="button"
                  key={preset}
                  className={preset === value ? "selected" : undefined}
                  onClick={() => pick(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <p className="time-picker-label">Часы</p>
            <div className="time-picker-hours">
              {HOURS.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={[
                    item === hour && "selected",
                    (Number(item) < 9 || Number(item) > 18) && "off-hours",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  // Час выбирается вместе с прежними минутами; окно остаётся открытым для минут.
                  onClick={() => pick(`${item}:${minute || "00"}`, false)}
                >
                  {item}
                </button>
              ))}
            </div>
            <p className="time-picker-label">Минуты</p>
            <div className="time-picker-minutes">
              {MINUTES.map((item) => (
                <button
                  type="button"
                  key={item}
                  className={item === minute ? "selected" : undefined}
                  onClick={() => pick(`${hour || "18"}:${item}`)}
                >
                  :{item}
                </button>
              ))}
            </div>
            <div className="date-calendar-foot">
              <span className="date-legend time-legend">рабочее время 09:00–18:00</span>
              <span className="date-calendar-actions">
                <button type="button" onClick={() => setOpen(false)}>
                  Готово
                </button>
              </span>
            </div>
          </div>,
          host(),
        )}
    </div>
  );
}

/**
 * Дата и время с тем же календарём, что у поля даты (вместо браузерного): дата выбирается в
 * календаре, время — в окне часов или набором «чч:мм». Значение хранится как у нативного
 * datetime-local: «YYYY-MM-DDTHH:MM» или пустая строка.
 */
export function DateTimeInput({
  value,
  onChange,
  disabled,
  ariaLabel,
  defaultTime = "18:00",
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  /** Время, которое ставится вместе с датой, если его ещё не ввели. */
  defaultTime?: string;
}) {
  const date = valid(value.slice(0, 10)) ? value.slice(0, 10) : "";
  const time = validTime(value.slice(11, 16)) ? value.slice(11, 16) : "";
  return (
    <div className={`date-time-input ${disabled ? "disabled" : ""}`}>
      <DateInput
        value={date}
        disabled={disabled}
        ariaLabel={ariaLabel && `${ariaLabel}: дата`}
        onChange={(next) => onChange(next ? `${next}T${time || defaultTime}` : "")}
      />
      <TimeInput
        value={time}
        disabled={disabled || !date}
        ariaLabel={ariaLabel ? `${ariaLabel}: время` : "Время"}
        onChange={(next) => date && onChange(`${date}T${next}`)}
      />
    </div>
  );
}

const RANGE_DASH = " — ";
/** «01.09.2026 — 11.09.2026»; пока конец не выбран, показывается только начало. */
export const displayRange = (start: string, end: string) =>
  valid(start) ? displayDate(start) + (valid(end) ? RANGE_DASH + displayDate(end) : "") : "";
/** Шестнадцать набранных цифр превращаются в «дд.мм.гггг — дд.мм.гггг». */
function maskRange(text: string) {
  const digits = text.replace(/\D/g, "").slice(0, 16);
  const from = maskTyped(digits.slice(0, 8));
  return digits.length > 8 ? from + RANGE_DASH + maskTyped(digits.slice(8)) : from;
}

/**
 * Начало и конец периода в одном поле с одним календарём: первый клик задаёт начало, второй —
 * конец; дни между ними подсвечиваются, а до второго клика подсветка идёт за указателем.
 */
export function DateRangeInput({
  start,
  end,
  onChange,
  disabled,
  ariaLabel,
  placeholder = "Выберите даты",
  min,
}: {
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  disabled?: boolean;
  /** Самая ранняя дата, которую можно выбрать (yyyy-mm-dd). */
  min?: string;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const { anchor, popup, place, host } = useCalendarPopup(open, setOpen);
  const [text, setText] = useState(displayRange(start, end));
  const [view, setView] = useState<View>("days");
  const allowed = (date: string) => !min || date >= min;
  const firstDay = () => (min && today() < min ? min : today());
  const [cursor, setCursor] = useState(valid(start) ? start : firstDay());
  const [hover, setHover] = useState<string>();
  useEffect(() => setText(displayRange(start, end)), [start, end]);

  // Есть начало, но нет конца: следующий клик завершает период.
  const pickingEnd = valid(start) && !valid(end);
  const pick = (date: string) => {
    if (!allowed(date)) return;
    setHover(undefined);
    setCursor(date);
    if (pickingEnd && date >= start) {
      onChange(start, date);
      setOpen(false);
    } else onChange(date, "");
  };
  const show = () => {
    if (disabled) return;
    setCursor(valid(start) ? start : firstDay());
    setView("days");
    setHover(undefined);
    setOpen(true);
  };
  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      setOpen(false);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (open && view === "days") pick(cursor);
      else show();
      return;
    }
    if (!open || view !== "days") {
      if (event.key === "ArrowDown") show();
      return;
    }
    moveCursor(event, cursor, setCursor);
  };
  // Подсветка заканчивается на выбранном конце или на дне под указателем.
  const last = valid(end) ? end : pickingEnd && hover && hover > start ? hover : "";

  return (
    <div className={`date-input date-range-input ${disabled ? "disabled" : ""}`} ref={anchor}>
      <input
        aria-label={ariaLabel}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={`${id}-calendar`}
        inputMode="numeric"
        placeholder={placeholder}
        disabled={disabled}
        value={text}
        onClick={show}
        onChange={(event) => {
          const next = maskRange(event.target.value);
          setText(next);
          const [from, to] = next.split(RANGE_DASH).map((part) => parseDate(part));
          if (!next) onChange("", "");
          else if ((from && !allowed(from)) || (to && !allowed(to))) return;
          else if (from && to && to >= from) {
            onChange(from, to);
            setCursor(to);
          } else if (from && from !== start) {
            onChange(from, "");
            setCursor(from);
          }
        }}
        onBlur={() => setText(displayRange(start, end))}
        onKeyDown={keyDown}
      />
      <CalendarButton disabled={disabled} onClick={() => (open ? setOpen(false) : show())} />
      {open && (
        <CalendarPanel
          id={id}
          popup={popup}
          host={host()}
          place={place}
          cursor={cursor}
          setCursor={setCursor}
          view={view}
          setView={setView}
          allowed={allowed}
          selected={(date) => date === start || date === end}
          dayClasses={(date) => [
            (date === start || date === end) && "selected",
            !!last && date === start && "range-start",
            !!last && date === last && "range-end",
            !valid(end) && date === last && "range-preview",
            !!last && date > start && date < last && "in-range",
          ]}
          onPick={pick}
          onHover={pickingEnd ? setHover : undefined}
          hint={pickingEnd ? "Выберите дату окончания" : "Выберите дату начала"}
          actions={
            (start || end) && (
              <button
                type="button"
                onClick={() => {
                  setHover(undefined);
                  onChange("", "");
                }}
              >
                Очистить
              </button>
            )
          }
        />
      )}
    </div>
  );
}
