import type { FormEvent, ReactNode } from "react";

export function SupportServiceForm(props: {
  title: string;
  description?: string;
  submitLabel: string;
  disabled?: boolean;
  onSubmit: (data: FormData) => Promise<boolean | void>;
  children: ReactNode;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const success = await props.onSubmit(new FormData(form));
    if (success !== false) form.reset();
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <div>
        <h2 className="font-semibold text-slate-900">{props.title}</h2>
        {props.description && <p className="mt-1 text-sm text-slate-500">{props.description}</p>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{props.children}</div>
      <button disabled={props.disabled} className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
        {props.submitLabel}
      </button>
    </form>
  );
}

export function SupportServiceField(props: {
  label: string;
  name: string;
  required?: boolean;
  type?: string;
  options?: Array<{ value: string; label: string }>;
  full?: boolean;
}) {
  const className = "mt-1 w-full rounded-md border border-slate-300 px-3 py-2 text-sm";
  return (
    <label className={`block text-sm font-medium text-slate-700 ${props.full ? "sm:col-span-2" : ""}`}>
      {props.label}
      {props.options ? (
        <select className={className} name={props.name} required={props.required}>
          {props.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      ) : props.type === "textarea" ? (
        <textarea className={className} name={props.name} required={props.required} rows={3} />
      ) : (
        <input className={className} name={props.name} required={props.required} type={props.type ?? "text"} />
      )}
    </label>
  );
}

export function SupportServiceRecords(props: {
  title: string;
  rows: Array<Record<string, unknown>>;
  fields: Array<{ key: string; label: string }>;
  emptyText?: string;
}) {
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <h2 className="border-b border-slate-200 px-4 py-3 font-semibold text-slate-900">{props.title} <span className="text-sm font-normal text-slate-500">({props.rows.length})</span></h2>
      {props.rows.length === 0 ? <p className="p-4 text-sm text-slate-500">{props.emptyText ?? "No records yet."}</p> : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>
              {props.fields.map((field) => <th className="px-4 py-2 font-semibold" key={field.key}>{field.label}</th>)}
            </tr></thead>
            <tbody className="divide-y divide-slate-100">
              {props.rows.map((row, index) => <tr key={String(row.id ?? index)}>
                {props.fields.map((field) => <td className="max-w-sm px-4 py-3 align-top text-slate-700" key={field.key}>
                  {row[field.key] === null || row[field.key] === undefined || row[field.key] === "" ? "—" :
                    typeof row[field.key] === "boolean" ? (row[field.key] ? "Yes" : "No") : String(row[field.key])}
                </td>)}
              </tr>)}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SupportServicesNotice(props: { error: string | null; feedback: string | null }) {
  return (
    <>
      {props.error && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-800">{props.error}</p>}
      {props.feedback && <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-800">{props.feedback}</p>}
    </>
  );
}

export function readServiceForm(data: FormData, key: string): string {
  return String(data.get(key) ?? "").trim();
}
