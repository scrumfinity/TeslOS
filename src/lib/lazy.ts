import { useEffect, useRef, useState } from "react";

// Progressively reveals a long list as the sentinel approaches the viewport.
export function useLazyLimit(total: number, step = 12) {
  const [state, setState] = useState({ total, limit: step });
  const sentinel = useRef<HTMLDivElement | null>(null);
  const limit =
    typeof IntersectionObserver === "undefined"
      ? total
      : state.total === total
        ? Math.min(state.limit, total)
        : Math.min(step, total);
  useEffect(() => {
    const node = sentinel.current;
    if (!node || limit >= total) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting))
          setState((previous) => {
            const current =
              previous.total === total ? previous.limit : step;
            return { total, limit: Math.min(total, current + step) };
          });
      },
      { rootMargin: "400px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [limit, total, step]);
  return { limit, sentinel };
}
