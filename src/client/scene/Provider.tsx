import React, { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';
import type { Invocation, Runtime } from './service';
import type Dialog from './Dialog';

const ScenePrinter = createContext<Runtime>(null);
export const useScenePrinter = () => useContext(ScenePrinter);

// 每个应用只挂载一个轻量入口，打印时才加载排版和预览依赖。
export function PrinterProvider({ children, runtime }: { children?: React.ReactNode; runtime: Runtime }) {
  const serial = useRef(0);
  const [active, setActive] = useState<{ id: number; call: Invocation; View: typeof Dialog }>();
  const close = useCallback(() => setActive(undefined), []);
  useLayoutEffect(() => {
    let alive = true;
    const release = runtime.bind((call) => {
      void import('./Dialog').then(({ default: View }) => {
        if (alive) setActive({ call, View, id: ++serial.current });
      }, call.reject);
    });
    return () => {
      alive = false;
      release();
    };
  }, [runtime]);
  return (
    <ScenePrinter.Provider value={runtime}>
      {children}
      {active && <active.View key={active.id} runtime={runtime} call={active.call} close={close} />}
    </ScenePrinter.Provider>
  );
}
