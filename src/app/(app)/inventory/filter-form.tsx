"use client";

import Form from "next/form";
import { useState } from "react";
import { Search } from "lucide-react";

/** Search box and status filter. Choosing a status applies it at once, with what is typed. */
export function FilterForm({
  q,
  filter,
  filters,
}: {
  q: string;
  filter: string;
  filters: Record<string, string>;
}) {
  // Follows the address, so "Show all" and the back button reset it. Not done with a `key`:
  // that would replace the box, and someone using the arrow keys would lose their place.
  const [shown, setShown] = useState(filter);
  const [chosen, setChosen] = useState(filter);
  if (shown !== filter) {
    setShown(filter);
    setChosen(filter);
  }

  return (
    <Form
      action="/inventory"
      scroll={false}
      role="search"
      className="mb-4 grid grid-cols-[minmax(0,1fr)_auto] gap-2 sm:flex sm:flex-wrap"
    >
      <div className="relative col-span-2 sm:w-80">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-500"
          aria-hidden
        />
        <input
          className="input pl-9"
          type="search"
          name="q"
          defaultValue={q}
          key={q}
          placeholder="Name, shelf or batch number"
          aria-label="Search medicines"
        />
      </div>
      <select
        className="input sm:w-56"
        name="filter"
        value={chosen}
        onChange={(e) => {
          setChosen(e.target.value);
          e.target.form?.requestSubmit();
        }}
        aria-label="Filter by status"
      >
        {Object.entries(filters).map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <button className="btn-secondary">Search</button>
    </Form>
  );
}
