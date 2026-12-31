import { useState, useRef, useMemo, useCallback, type ReactNode } from "react";
import { PickerContext, SheetContext, type PickedCategory, type PickerOptions, type SheetEntry } from "./hooks";
export function CategoryPickerProvider({ children, render }: { children: ReactNode; render: (props: { options: PickerOptions; resolve: (v: PickedCategory | "root" | undefined) => void }) => ReactNode }) {
  const [state, setState] = useState<{ options: PickerOptions; resolve: (v: PickedCategory | "root" | undefined) => void } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const pick = useCallback(
    (options: PickerOptions) => {
      stateRef.current?.resolve(undefined);
      return new Promise<PickedCategory | "root" | undefined>((resolve) => {
        setState({ options, resolve });
      });
    },
    [],
  );
  return (
    <PickerContext.Provider value={pick}>
      {children}
      {state
        ? render({
            options: state.options,
            resolve: (v) => {
              state.resolve(v);
              setState(null);
            },
          })
        : null}
    </PickerContext.Provider>
  );
}
export function SheetProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<SheetEntry[]>([]);
  const openListing = useCallback(
    (id: string) =>
      setStack((s) => {
        const top = s[s.length - 1];
        if (top?.type === "listing" && top.id === id) return s;
        return [...s.slice(-4), { type: "listing" as const, id }];
      }),
    [],
  );
  const openUser = useCallback(
    (id: string) =>
      setStack((s) => {
        const top = s[s.length - 1];
        if (top?.type === "user" && top.id === id) return s;
        return [...s.slice(-4), { type: "user" as const, id }];
      }),
    [],
  );
  const back = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  const close = useCallback(() => setStack([]), []);
  const value = useMemo(() => ({ stack, openListing, openUser, back, close }), [stack, openListing, openUser, back, close]);
  return <SheetContext.Provider value={value}>{children}</SheetContext.Provider>;
}

