import { type Section, type Page, pages } from "./core";
import { useSpace } from "./session";
import { Select } from "./widgets";

export function Chapter({ section, page }: { section: Section; page: Page }) {
  const { open } = useSpace();
  const { items, title, icon: Icon } = section;
  const group = items[0];
  const tone = ["stores", "orders"].includes(group)
    ? "amber"
    : ["reports", "inbox", "users"].includes(group)
      ? "teal"
      : ["system", "site", "automatic"].includes(group)
        ? "blue"
        : "violet";
  return (
    <div className={"sky-page-head " + tone}>
      <div className="sky-chapter-name">
        {items.length > 1 ? (
          <Select
            label="Bölüm değiştir"
            value={page}
            choices={Object.fromEntries(items.map((id) => [id, pages[id]]))}
            change={(id) => open(id as Page)}
          />
        ) : (
          <small>GeldeSat</small>
        )}
        <h1>{pages[page]}</h1>
        {items.length > 1 && <span aria-hidden="true">{title}</span>}
      </div>
      <svg className="sky-chapter-art" viewBox="0 0 358 118" aria-hidden="true" fill="none">
        <defs>
          <linearGradient id="sky-face" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="var(--ink-light)" />
            <stop offset="1" stopColor="var(--ink)" />
          </linearGradient>
          <linearGradient id="sky-paper" x1="0" y1="0" x2="1" y2="1">
            <stop stopColor="white" />
            <stop offset="1" stopColor="#e8e7ff" />
          </linearGradient>
          <radialGradient id="sky-bead" cx="32%" cy="22%" r="78%">
            <stop stopColor="#fff5b6" />
            <stop offset=".43" stopColor="#ffb979" />
            <stop offset="1" stopColor="#f37559" />
          </radialGradient>
        </defs>
        <g stroke="var(--ink)" strokeOpacity=".22" transform="rotate(-13 213 64)">
          <ellipse cx="215" cy="61" rx="155" ry="31" strokeDasharray="3 5" />
          <ellipse cx="215" cy="61" rx="128" ry="49" />
          <ellipse cx="215" cy="61" rx="103" ry="65" strokeOpacity=".13" />
        </g>
        <circle cx="115" cy="54" r="6" fill="url(#sky-bead)" />
        <circle cx="300" cy="82" r="10" fill="url(#sky-bead)" />
        <g fill="var(--ink-light)">
          <circle cx="69" cy="88" r="4" />
          <circle cx="274" cy="29" r="4" />
          <path d="m135 68 3 9 9 3-9 3-3 9-3-9-9-3 9-3zm178-49 2 6 6 2-6 2-2 6-2-6-6-2 6-2z" />
        </g>
        <g transform="translate(210 60) rotate(-11) skewY(-4)">
          <rect
            x="-41"
            y="-38"
            width="78"
            height="78"
            rx="19"
            transform="rotate(32)"
            fill="var(--ink)"
            opacity=".3"
          />
          <rect
            x="-39"
            y="-40"
            width="78"
            height="78"
            rx="17"
            transform="rotate(20)"
            fill="url(#sky-paper)"
            stroke="white"
          />
          <rect x="-40" y="-39" width="78" height="78" rx="18" fill="var(--ink)" />
          <rect
            x="-41"
            y="-43"
            width="78"
            height="78"
            rx="18"
            fill="url(#sky-face)"
            stroke="#fff"
            strokeOpacity=".66"
          />
          <g transform="translate(-23 -25) scale(1.75)" color="white">
            <Icon size={24} strokeWidth={1.65} />
          </g>
        </g>
      </svg>
    </div>
  );
}
