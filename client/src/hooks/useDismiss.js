import { useEffect, useRef } from "react";

// Closes an open menu on a click anywhere outside it, or on Escape. Put the
// returned ref on the element holding both the menu and the button that
// opens it, so clicking that button again isn't counted as "outside".
export function useDismiss(open, onDismiss) {
  const ref = useRef(null);
  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;

  useEffect(() => {
    if (!open) return undefined;
    function handleMouseDown(e) {
      if (ref.current && !ref.current.contains(e.target)) dismiss.current();
    }
    function handleKeyDown(e) {
      if (e.key === "Escape") dismiss.current();
    }
    document.addEventListener("mousedown", handleMouseDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleMouseDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return ref;
}
