/**
 * Composants d'interface partagés (système de design GYFFAWO).
 * Styles : src/styles/index.css (classes `ui-*`).
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Link, type LinkProps } from "react-router-dom";
import { Icon, type IconName } from "./Icon";
import type { Tone } from "../lib/labels";
import { initials as toInitials } from "../lib/format";

const cx = (...classes: (string | false | null | undefined)[]) => classes.filter(Boolean).join(" ");

// --- Boutons -------------------------------------------------------------

type Variant = "primary" | "secondary" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md";

export function Button({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  loading,
  children,
  className,
  type = "button",
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
}) {
  return (
    <button
      type={type}
      className={cx("ui-btn", `ui-btn-${variant}`, size === "sm" && "ui-btn-sm", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="ui-spinner" aria-hidden="true" /> : icon && <Icon name={icon} size={size === "sm" ? 15 : 17} />}
      {children && <span>{children}</span>}
      {iconRight && !loading && <Icon name={iconRight} size={size === "sm" ? 15 : 17} />}
    </button>
  );
}

export function ButtonLink({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  children,
  className,
  ...rest
}: LinkProps & { variant?: Variant; size?: Size; icon?: IconName; iconRight?: IconName }) {
  return (
    <Link className={cx("ui-btn", `ui-btn-${variant}`, size === "sm" && "ui-btn-sm", className)} {...rest}>
      {icon && <Icon name={icon} size={size === "sm" ? 15 : 17} />}
      <span>{children}</span>
      {iconRight && <Icon name={iconRight} size={size === "sm" ? 15 : 17} />}
    </Link>
  );
}

export function IconButton({
  icon,
  label,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: IconName; label: string }) {
  return (
    <button type="button" className={cx("ui-icon-btn", className)} aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={18} />
    </button>
  );
}

// --- Conteneurs ----------------------------------------------------------

export function Card({
  children,
  className,
  padded = true,
  as: Tag = "section",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  padded?: boolean;
  as?: "section" | "div" | "article";
  id?: string;
  "aria-labelledby"?: string;
}) {
  return (
    <Tag className={cx("ui-card", padded && "ui-card-padded", className)} {...rest}>
      {children}
    </Tag>
  );
}

export function CardHeader({
  title,
  subtitle,
  icon,
  actions,
  id,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: IconName;
  actions?: ReactNode;
  id?: string;
}) {
  return (
    <header className="ui-card-header">
      <div className="ui-card-heading">
        {icon && (
          <span className="ui-card-icon">
            <Icon name={icon} size={18} />
          </span>
        )}
        <div className="min-w-0">
          <h2 id={id} className="ui-card-title">
            {title}
          </h2>
          {subtitle && <p className="ui-card-subtitle">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="ui-card-actions">{actions}</div>}
    </header>
  );
}

export function PageHeader({
  title,
  eyebrow,
  description,
  actions,
  back,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { to: string; label: string };
}) {
  return (
    <div className="ui-page-header">
      {back && (
        <Link to={back.to} className="ui-back-link">
          <Icon name="arrowLeft" size={15} /> {back.label}
        </Link>
      )}
      <div className="ui-page-header-row">
        <div className="min-w-0">
          {eyebrow && <p className="ui-eyebrow">{eyebrow}</p>}
          <h1 className="ui-page-title">{title}</h1>
          {description && <p className="ui-page-description">{description}</p>}
        </div>
        {actions && <div className="ui-page-actions">{actions}</div>}
      </div>
    </div>
  );
}

// --- Indicateurs ---------------------------------------------------------

export function Badge({ tone = "neutral", children, dot }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return (
    <span className={cx("ui-badge", `ui-tone-${tone}`)}>
      {dot && <span className="ui-badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export function Avatar({
  first,
  last,
  size = "md",
  tone = "brand",
}: {
  first?: string | null;
  last?: string | null;
  size?: "sm" | "md" | "lg";
  tone?: "brand" | "accent" | "neutral";
}) {
  return (
    <span className={cx("ui-avatar", `ui-avatar-${size}`, `ui-avatar-${tone}`)} aria-hidden="true">
      {toInitials(first, last)}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = "brand",
  to,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: IconName;
  tone?: Tone;
  to?: string;
}) {
  const content = (
    <>
      <div className="ui-stat-top">
        <span className="ui-stat-label">{label}</span>
        {icon && (
          <span className={cx("ui-stat-icon", `ui-tone-${tone}`)}>
            <Icon name={icon} size={17} />
          </span>
        )}
      </div>
      <strong className="ui-stat-value">{value}</strong>
      {hint && <span className="ui-stat-hint">{hint}</span>}
    </>
  );
  return to ? (
    <Link to={to} className="ui-stat ui-stat-link">
      {content}
    </Link>
  ) : (
    <div className="ui-stat">{content}</div>
  );
}

// --- États ---------------------------------------------------------------

export function Spinner({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="ui-loading" role="status" aria-live="polite">
      <span className="ui-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ lines = 3 }: { lines?: number }) {
  return (
    <div className="ui-skeleton" role="status" aria-label="Chargement">
      {Array.from({ length: lines }, (_, index) => (
        <span key={index} style={{ width: `${92 - index * 14}%` }} />
      ))}
    </div>
  );
}

export function EmptyState({
  icon = "inbox",
  title,
  description,
  action,
  compact,
}: {
  icon?: IconName;
  title: string;
  description?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx("ui-empty", compact && "ui-empty-compact")}>
      <span className="ui-empty-icon">
        <Icon name={icon} size={compact ? 18 : 22} />
      </span>
      <div>
        <p className="ui-empty-title">{title}</p>
        {description && <p className="ui-empty-text">{description}</p>}
      </div>
      {action && <div className="ui-empty-action">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry, title = "Chargement impossible" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return (
    <div className="ui-error-state" role="alert">
      <Icon name="alert" size={20} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-sm opacity-90">{message}</p>
      </div>
      {onRetry && (
        <Button size="sm" icon="refresh" onClick={onRetry}>
          Réessayer
        </Button>
      )}
    </div>
  );
}

export function Notice({
  tone = "info",
  title,
  children,
  icon,
  action,
}: {
  tone?: "info" | "success" | "warning" | "danger" | "neutral";
  title?: ReactNode;
  children?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
}) {
  const defaultIcon: Record<string, IconName> = {
    info: "info",
    success: "check",
    warning: "alert",
    danger: "shieldAlert",
    neutral: "info",
  };
  return (
    <div className={cx("ui-notice", `ui-notice-${tone}`)} role={tone === "danger" ? "alert" : "note"}>
      <Icon name={icon ?? defaultIcon[tone]} size={18} />
      <div className="min-w-0 flex-1">
        {title && <p className="ui-notice-title">{title}</p>}
        {children && <div className="ui-notice-body">{children}</div>}
      </div>
      {action}
    </div>
  );
}

export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="ui-form-error" role="alert">
      <Icon name="alert" size={15} /> {message}
    </p>
  );
}

// --- Champs de formulaire -----------------------------------------------

interface FieldShell {
  label: ReactNode;
  hint?: ReactNode;
  error?: string[] | string;
  className?: string;
  optional?: boolean;
}

function FieldWrap({
  id,
  label,
  hint,
  error,
  className,
  required,
  optional,
  children,
}: FieldShell & { id: string; required?: boolean; children: ReactNode }) {
  const errors = Array.isArray(error) ? error : error ? [error] : [];
  return (
    <div className={cx("ui-field", errors.length > 0 && "ui-field-invalid", className)}>
      <label htmlFor={id} className="ui-label">
        {label}
        {required && (
          <span className="ui-required" aria-hidden="true">
            *
          </span>
        )}
        {optional && <span className="ui-optional">facultatif</span>}
      </label>
      {children}
      {hint && errors.length === 0 && (
        <p id={`${id}-hint`} className="ui-hint">
          {hint}
        </p>
      )}
      {errors.map((message) => (
        <p key={message} id={`${id}-error`} className="ui-field-error">
          {message}
        </p>
      ))}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  className,
  optional,
  ...input
}: FieldShell & InputHTMLAttributes<HTMLInputElement>) {
  const generated = useId();
  const id = input.id ?? generated;
  const invalid = Boolean(error && (Array.isArray(error) ? error.length : true));
  return (
    <FieldWrap id={id} label={label} hint={hint} error={error} className={className} required={input.required} optional={optional}>
      <input
        id={id}
        className="ui-input"
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...input}
      />
    </FieldWrap>
  );
}

export function TextArea({
  label,
  hint,
  error,
  className,
  optional,
  ...input
}: FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const generated = useId();
  const id = input.id ?? generated;
  const invalid = Boolean(error && (Array.isArray(error) ? error.length : true));
  return (
    <FieldWrap id={id} label={label} hint={hint} error={error} className={className} required={input.required} optional={optional}>
      <textarea
        id={id}
        className="ui-input ui-textarea"
        rows={input.rows ?? 3}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${id}-error` : hint ? `${id}-hint` : undefined}
        {...input}
      />
    </FieldWrap>
  );
}

export function SelectField({
  label,
  hint,
  error,
  className,
  options,
  placeholder,
  optional,
  ...select
}: FieldShell &
  SelectHTMLAttributes<HTMLSelectElement> & { options: [string, string][]; placeholder?: string }) {
  const generated = useId();
  const id = select.id ?? generated;
  const invalid = Boolean(error && (Array.isArray(error) ? error.length : true));
  return (
    <FieldWrap id={id} label={label} hint={hint} error={error} className={className} required={select.required} optional={optional}>
      <div className="ui-select-wrap">
        <select id={id} className="ui-input ui-select" aria-invalid={invalid || undefined} {...select}>
          {placeholder !== undefined && (
            <option value="" disabled={select.required}>
              {placeholder}
            </option>
          )}
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
        <Icon name="chevronDown" size={16} className="ui-select-icon" />
      </div>
    </FieldWrap>
  );
}

export function Checkbox({
  label,
  description,
  ...input
}: { label: ReactNode; description?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  const generated = useId();
  const id = input.id ?? generated;
  return (
    <label htmlFor={id} className="ui-checkbox">
      <input id={id} type="checkbox" {...input} />
      <span>
        <span className="ui-checkbox-label">{label}</span>
        {description && <span className="ui-checkbox-description">{description}</span>}
      </span>
    </label>
  );
}

export function FormGrid({ children, cols = 2 }: { children: ReactNode; cols?: 1 | 2 | 3 }) {
  return <div className={cx("ui-form-grid", `ui-form-grid-${cols}`)}>{children}</div>;
}

export function FormActions({ children }: { children: ReactNode }) {
  return <div className="ui-form-actions">{children}</div>;
}

// --- Données -------------------------------------------------------------

export interface Column<T> {
  key: string;
  header: ReactNode;
  /** Libellé affiché devant la valeur en présentation carte (mobile). Par défaut : `header` s'il s'agit d'un texte. */
  label?: string;
  cell: (row: T) => ReactNode;
  align?: "left" | "right";
  /** Colonne principale : affichée en tête de carte sur mobile. */
  primary?: boolean;
  /** Colonne d'actions : alignée à droite, en pied de carte sur mobile. */
  actions?: boolean;
  /** Masquer la colonne sur écran intermédiaire (768 px → lg ou xl). Toujours visible sur mobile (carte) et grand écran. */
  hideBelow?: "lg" | "xl";
  className?: string;
  /** Tri côté client : à réserver aux listes chargées en entier (pas aux listes paginées par l'API). */
  sortValue?: (row: T) => string | number | null | undefined;
  /** Valeur vide : la ligne est omise de la carte mobile. */
  isEmpty?: (row: T) => boolean;
  /** Omise en présentation carte (information déjà résumée dans la colonne principale). */
  hideInCards?: boolean;
}

/**
 * Tableau de données du système de design : en-têtes, alignements, colonnes secondaires,
 * lignes cliquables (accessibles au clavier) et présentation en cartes sous 768 px.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  onRowClick,
  rowLabel,
  rowClassName,
  caption,
  initialSort,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Libellé accessible de l'action de ligne (ex. « Ouvrir le dossier de … »). */
  rowLabel?: (row: T) => string;
  rowClassName?: (row: T) => string | undefined;
  caption?: string;
  initialSort?: { key: string; direction: "asc" | "desc" };
}) {
  const [sort, setSort] = useState(initialSort);
  const sortColumn = sort && columns.find((column) => column.key === sort.key && column.sortValue);
  const sorted = sortColumn
    ? [...rows].sort((a, b) => {
        const left = sortColumn.sortValue!(a) ?? "";
        const right = sortColumn.sortValue!(b) ?? "";
        const order = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right), "fr", { numeric: true });
        return sort!.direction === "asc" ? order : -order;
      })
    : rows;
  const toggleSort = (key: string) =>
    setSort((current) => (current?.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }));
  const colClass = (column: Column<T>) =>
    cx(column.align === "right" && "text-right", column.hideBelow && `ui-col-${column.hideBelow}`, column.hideInCards && "ui-hide-card", column.className);

  return (
    <div className="ui-table-wrap ui-rtable-wrap">
      <table className={cx("ui-table ui-rtable", onRowClick && "ui-table-clickable")}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={colClass(column)}
                aria-sort={sort?.key === column.key ? (sort.direction === "asc" ? "ascending" : "descending") : undefined}
              >
                {column.sortValue ? (
                  <button type="button" className="ui-th-sort" onClick={() => toggleSort(column.key)}>
                    {column.header}
                    <Icon
                      name={sort?.key === column.key && sort.direction === "desc" ? "chevronDown" : "chevronUp"}
                      size={13}
                      className={sort?.key === column.key ? "text-brand-600" : "opacity-40"}
                    />
                  </button>
                ) : column.actions ? (
                  <span className="sr-only">{column.header}</span>
                ) : (
                  column.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr
              key={rowKey(row)}
              className={rowClassName?.(row)}
              onClick={
                onRowClick
                  ? (event) => {
                      // Les contrôles internes (liens, boutons) gardent leur propre action.
                      if ((event.target as HTMLElement).closest("a,button,input,select,textarea,label")) return;
                      onRowClick(row);
                    }
                  : undefined
              }
            >
              {columns.map((column, index) => {
                const content = column.cell(row);
                const empty = column.isEmpty?.(row) ?? (content === null || content === undefined || content === "" || content === false);
                const first = index === 0 && onRowClick;
                return (
                  <td
                    key={column.key}
                    className={colClass(column)}
                    data-label={column.label ?? (typeof column.header === "string" ? column.header : undefined)}
                    data-primary={column.primary || undefined}
                    data-actions={column.actions || undefined}
                    data-empty={empty || undefined}
                  >
                    {first ? (
                      <button
                        type="button"
                        className="block w-full min-w-0 text-left focus-visible:outline-offset-4"
                        aria-label={rowLabel?.(row)}
                        onClick={() => onRowClick(row)}
                      >
                        {content}
                      </button>
                    ) : (
                      content
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Barre de filtres d'une liste. Sur mobile, repliée derrière un bouton (avec le nombre de
 * filtres actifs) pour que les résultats restent visibles ; toujours dépliée dès 640 px.
 */
export function FilterBar({ children, active = 0 }: { children: ReactNode; active?: number }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-line">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:hidden">
        <Button size="sm" icon="filter" variant={active ? "subtle" : "secondary"} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? "Masquer les filtres" : "Filtres"}
          {active > 0 && !open ? ` (${active})` : ""}
        </Button>
      </div>
      <div className={cx("ui-filters border-b-0", !open && "max-sm:hidden", open && "max-sm:pt-0")}>{children}</div>
    </div>
  );
}

/** Grille d'indicateurs clés : 2 colonnes sur mobile, 4 sur grand écran. */
export function StatGrid({ children, cols = 4 }: { children: ReactNode; cols?: 2 | 3 | 4 }) {
  return <div className={cx("ui-stat-grid", cols === 3 && "xl:grid-cols-3", cols === 2 && "xl:grid-cols-2")}>{children}</div>;
}

export function DescriptionList({
  items,
  cols = 2,
}: {
  items: { label: string; value: ReactNode; empty?: boolean }[];
  cols?: 1 | 2 | 3;
}) {
  return (
    <dl className={cx("ui-dl", `ui-dl-${cols}`)}>
      {items.map((item) => (
        <div key={item.label} className="ui-dl-item">
          <dt>{item.label}</dt>
          <dd className={item.empty ? "ui-dd-empty" : undefined}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Pagination({
  page,
  count,
  pageSize = 25,
  hasNext,
  hasPrevious,
  onChange,
}: {
  page: number;
  count: number;
  pageSize?: number;
  hasNext: boolean;
  hasPrevious: boolean;
  onChange: (page: number) => void;
}) {
  if (count <= pageSize && page === 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, count);
  return (
    <nav className="ui-pagination" aria-label="Pagination">
      <span>
        {from}–{to} sur {count}
      </span>
      <div className="flex gap-2">
        <Button size="sm" icon="chevronLeft" disabled={!hasPrevious} onClick={() => onChange(page - 1)}>
          Précédent
        </Button>
        <Button size="sm" iconRight="chevronRight" disabled={!hasNext} onClick={() => onChange(page + 1)}>
          Suivant
        </Button>
      </div>
    </nav>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { value: T; label: string; count?: number; icon?: IconName }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="ui-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={tab.value === value}
          className={cx("ui-tab", tab.value === value && "ui-tab-active")}
          onClick={() => onChange(tab.value)}
        >
          {tab.icon && <Icon name={tab.icon} size={15} />}
          {tab.label}
          {tab.count !== undefined && <span className="ui-tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label: string;
}) {
  return (
    <div className="ui-search">
      <Icon name="search" size={17} />
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
      />
      {value && <IconButton icon="x" label="Effacer la recherche" onClick={() => onChange("")} />}
    </div>
  );
}

// --- Fenêtres ------------------------------------------------------------

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseRef.current();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    const focusable = panelRef.current?.querySelector<HTMLElement>(
      "input:not([type=hidden]),select,textarea,button:not([data-close])",
    );
    (focusable ?? panelRef.current)?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      previous?.focus?.();
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    <div className="ui-modal-root">
      <div className="ui-modal-backdrop" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className={cx("ui-modal", `ui-modal-${size}`)}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className="ui-modal-header">
          <div className="min-w-0">
            <h2 id={titleId} className="ui-modal-title">
              {title}
            </h2>
            {description && <p className="ui-modal-description">{description}</p>}
          </div>
          <IconButton icon="x" label="Fermer" onClick={onClose} data-close />
        </header>
        <div className="ui-modal-body">{children}</div>
        {footer && <footer className="ui-modal-footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Confirmation d'une action sensible. Avec `reasonLabel`, un motif est exigé
 * (ex. annulation d'une saisie : 5 caractères minimum côté backend).
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = "Confirmer",
  tone = "primary",
  reasonLabel,
  reasonMinLength = 5,
  busy,
  error,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  tone?: "primary" | "danger";
  reasonLabel?: string;
  reasonMinLength?: number;
  busy?: boolean;
  error?: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  useEffect(() => {
    if (open) setReason("");
  }, [open]);
  const tooShort = reasonLabel !== undefined && reason.trim().length < reasonMinLength;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            loading={busy}
            disabled={tooShort}
            onClick={() => onConfirm(reason.trim())}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="text-sm text-ink-soft">{message}</div>
        {reasonLabel !== undefined && (
          <TextArea
            label={reasonLabel}
            required
            minLength={reasonMinLength}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            hint={`${reasonMinLength} caractères minimum. Le motif est conservé dans l'historique.`}
          />
        )}
        <FormError message={error} />
      </div>
    </Modal>
  );
}

// --- Notifications éphémères --------------------------------------------

interface Toast {
  id: number;
  message: string;
  tone: "success" | "danger" | "info";
}

const ToastContext = createContext<(message: string, tone?: Toast["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, tone: Toast["tone"] = "success") => {
    const id = Date.now() + Math.random();
    setToasts((items) => [...items.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((items) => items.filter((item) => item.id !== id)), 4500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="ui-toasts" aria-live="polite" aria-atomic="false">
        {toasts.map((toast) => (
          <div key={toast.id} className={cx("ui-toast", `ui-toast-${toast.tone}`)} role="status">
            <Icon name={toast.tone === "success" ? "check" : toast.tone === "danger" ? "alert" : "info"} size={17} />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
