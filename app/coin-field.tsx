"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { filterCoins, type ListedCoin } from "@/lib/coinList";

/** Searchable coin list. The input keeps name="coin" so the form and ?coin= links stay the same. */
export function CoinField({ coins, value }: { coins: ListedCoin[]; value: string }) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const optRefs = useRef<(HTMLDivElement | null)[]>([]);
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const [browse, setBrowse] = useState(false);
  const [active, setActive] = useState(0);
  const moved = useRef(false);

  const shown = useMemo(() => filterCoins(coins, browse ? "" : text), [coins, text, browse]);

  useEffect(() => {
    setActive(0);
  }, [text, browse]);

  useEffect(() => {
    if (!open) return;
    optRefs.current[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open, shown.length]);

  function choose(coin: ListedCoin) {
    setText(coin.label);
    setBrowse(false);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) {
        setBrowse(true);
        setOpen(true);
        return;
      }
      moved.current = true;
      setActive((i) => Math.min(i + 1, Math.max(shown.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moved.current = true;
      setOpen(true);
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Home" && open) {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End" && open) {
      e.preventDefault();
      setActive(Math.max(shown.length - 1, 0));
    } else if (e.key === "Enter" && open && shown[active] && (!browse || moved.current)) {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div className="coinbox" ref={root}>
      <input
        name="coin"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && shown[active] ? `${listId}-${shown[active].id}` : undefined}
        value={text}
        autoComplete="off"
        spellCheck={false}
        placeholder="Symbol or name"
        onChange={(e) => {
          setText(e.target.value);
          setBrowse(false);
          setOpen(true);
        }}
        onFocus={() => {
          moved.current = false;
          setBrowse(true);
          setOpen(true);
        }}
        onBlur={(e) => {
          const next = e.relatedTarget as Node | null;
          if (next && root.current?.contains(next)) return;
          setOpen(false);
        }}
        onKeyDown={onKeyDown}
      />
      {open && (
        <div className="coinlist" id={listId} role="listbox" aria-label="Coins">
          {shown.length === 0 ? (
            <div className="coinempty">No coin matches.</div>
          ) : (
            shown.map((c, i) => (
              <div
                key={c.id}
                id={`${listId}-${c.id}`}
                role="option"
                aria-selected={i === active}
                ref={(el) => {
                  optRefs.current[i] = el;
                }}
                className={i === active ? "on" : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(c);
                }}
                onMouseEnter={() => setActive(i)}
              >
                <span className="sym">{c.label}</span>
                {c.name !== c.label && <span className="nm">{c.name}</span>}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
