import { createContext, useContext, useState, type ReactNode } from "react";

/**
 * シートの中の画面送り(NavigationStack + NavigationLink)。push で右から重ね、pop で戻る
 */
interface NavCtx {
  push: (view: ReactNode) => void;
  pop: () => void;
  depth: number;
}

const Ctx = createContext<NavCtx>({ push: () => {}, pop: () => {}, depth: 0 });

export function useNav(): NavCtx {
  return useContext(Ctx);
}

export function NavStack({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<{ id: number; view: ReactNode; leaving?: boolean }[]>([]);
  const push = (view: ReactNode) => setStack((s) => [...s, { id: Date.now() + Math.random(), view }]);
  const pop = () => {
    setStack((s) => s.map((x, i) => (i === s.length - 1 ? { ...x, leaving: true } : x)));
    window.setTimeout(() => setStack((s) => s.filter((x) => !x.leaving)), 280);
  };
  return (
    <div style={{ position: "relative", flex: 1, minHeight: 0, overflow: "hidden", display: "flex", flexDirection: "column" }}>
      <Ctx.Provider value={{ push, pop, depth: 0 }}>
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{children}</div>
      </Ctx.Provider>
      {stack.map((x, i) => (
        <Ctx.Provider key={x.id} value={{ push, pop, depth: i + 1 }}>
          <Page leaving={!!x.leaving}>{x.view}</Page>
        </Ctx.Provider>
      ))}
    </div>
  );
}

function Page({ children, leaving }: { children: ReactNode; leaving: boolean }) {
  const [entered, setEntered] = useState(false);
  if (!entered) requestAnimationFrame(() => requestAnimationFrame(() => setEntered(true)));
  return (
    <div
      style={{
        position: "absolute", inset: 0, zIndex: 10, background: "inherit", display: "flex", flexDirection: "column",
        backgroundColor: "var(--system-grouped-background)",
        transform: `translateX(${entered && !leaving ? 0 : 100}%)`, transition: "transform 280ms cubic-bezier(0.2, 0.9, 0.3, 1)",
        boxShadow: "-4px 0 12px rgb(0 0 0 / 0.08)",
      }}
    >
      {children}
    </div>
  );
}
