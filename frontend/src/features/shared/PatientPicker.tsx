/**
 * Sélection d'une patiente par recherche serveur (`GET /patients/?search=`).
 * Remplace les listes déroulantes limitées à la première page de résultats.
 */
import { useEffect, useId, useState } from "react";
import { api } from "../../api/endpoints";
import { useDebounced, useQuery } from "../../api/hooks";
import type { Patient } from "../../api/types";
import { Icon } from "../../components/Icon";
import { Avatar, IconButton } from "../../components/ui";
import { fullName } from "../../lib/format";

export function PatientPicker({
  value,
  onChange,
  label = "Patiente",
  required,
  error,
}: {
  value: Patient | null;
  onChange: (patient: Patient | null) => void;
  label?: string;
  required?: boolean;
  error?: string[];
}) {
  const id = useId();
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const search = useDebounced(term.trim(), 300);
  const results = useQuery(() => api.patients.list({ search, page_size: 8 }), [search], { enabled: open && !value });

  useEffect(() => {
    if (value) setOpen(false);
  }, [value]);

  return (
    <div className={`ui-field ${error?.length ? "ui-field-invalid" : ""}`}>
      <label htmlFor={id} className="ui-label">
        {label}
        {required && <span className="ui-required">*</span>}
      </label>
      {value ? (
        <div className="flex items-center gap-3 rounded-[10px] border border-brand-200 bg-brand-50/60 px-3 py-2">
          <Avatar first={value.first_name} last={value.last_name} size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{fullName(value)}</p>
            <p className="text-[12.5px] text-ink-muted">Dossier {value.record_number}</p>
          </div>
          <IconButton icon="x" label="Changer de patiente" onClick={() => onChange(null)} />
        </div>
      ) : (
        <div
          className="relative"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOpen(false);
          }}
        >
          <div className="ui-search">
            <Icon name="search" size={17} />
            <input
              id={id}
              value={term}
              onChange={(event) => {
                setTerm(event.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              placeholder="Nom, prénom, n° de dossier ou téléphone"
              autoComplete="off"
              role="combobox"
              aria-expanded={open}
              aria-controls={`${id}-list`}
            />
          </div>
          {open && (
            <div id={`${id}-list`} role="listbox" className="app-popover left-0 w-full">
              {results.loading ? (
                <p className="p-4 text-[13.5px] text-ink-muted">Recherche…</p>
              ) : results.error ? (
                <p className="p-4 text-[13.5px] text-danger-600">{results.error.message}</p>
              ) : !results.data?.results.length ? (
                <p className="p-4 text-[13.5px] text-ink-muted">Aucune patiente trouvée.</p>
              ) : (
                <ul className="max-h-72 overflow-y-auto py-1">
                  {results.data.results.map((patient) => (
                    <li key={patient.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={false}
                        className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-brand-50"
                        onClick={() => onChange(patient)}
                      >
                        <Avatar first={patient.first_name} last={patient.last_name} size="sm" />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold">{fullName(patient)}</span>
                          <span className="block text-[12.5px] text-ink-muted">
                            {patient.record_number}
                            {patient.locality ? ` · ${patient.locality}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {results.data && results.data.count > results.data.results.length && (
                <p className="border-t border-line px-4 py-2 text-[12px] text-ink-muted">
                  {results.data.count} résultats : affinez la recherche.
                </p>
              )}
            </div>
          )}
        </div>
      )}
      {error?.map((message) => (
        <p key={message} className="ui-field-error">
          {message}
        </p>
      ))}
    </div>
  );
}
