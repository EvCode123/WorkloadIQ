"use client";
import { useState } from "react";
import { Plus, X } from "lucide-react";

/**
 * A list of short text values (e.g. job titles). Type and press Enter (or a comma)
 * to add one. Values are submitted as `${name}[]`; whatever is still typed in the
 * box is submitted too, so nothing is lost if the user forgets to press Enter.
 */
export function TagInput({
  id,
  name,
  defaultValue = [],
  max = 5,
  maxLength = 80,
  placeholder,
}: {
  id?: string;
  name: string;
  defaultValue?: string[];
  max?: number;
  maxLength?: number;
  placeholder?: string;
}) {
  const [tags, setTags] = useState<string[]>(defaultValue);
  const [draft, setDraft] = useState("");
  const full = tags.length >= max;

  function add() {
    const v = draft.trim().replace(/,+$/, "").trim();
    if (!v) return;
    if (!tags.some((t) => t.toLowerCase() === v.toLowerCase()) && !full) setTags([...tags, v]);
    setDraft("");
  }

  return (
    <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1.5 focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
      {tags.map((t, i) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-full bg-primary-soft py-0.5 pl-2.5 pr-1 text-[13px] text-primary">
          {t}
          <input type="hidden" name={`${name}[]`} value={t} />
          <button
            type="button"
            onClick={() => setTags(tags.filter((_, j) => j !== i))}
            className="rounded-full p-0.5 hover:bg-primary/15"
            aria-label={`Remove ${t}`}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      {!full && (
        <>
          <input
            id={id}
            name={`${name}[]`}
            value={draft}
            maxLength={maxLength}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === ",") {
                e.preventDefault();
                add();
              } else if (e.key === "Backspace" && !draft && tags.length) {
                setTags(tags.slice(0, -1));
              }
            }}
            onBlur={add}
            placeholder={tags.length ? "Add another…" : placeholder}
            className="h-7 min-w-32 flex-1 bg-transparent px-1 text-sm text-fg outline-none placeholder:text-subtle"
          />
          {draft.trim() && (
            <button type="button" onClick={add} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-primary hover:bg-primary-soft">
              <Plus className="h-3 w-3" /> Add
            </button>
          )}
        </>
      )}
    </div>
  );
}
