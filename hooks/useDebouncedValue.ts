import { useEffect, useState } from "react";

/** Follows `value` but only after it has stopped changing for `ms` - keeps a search box from re-filtering and re-loading card photos on every keystroke. */
export function useDebouncedValue<T>(value: T, ms = 200): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return debounced;
}
