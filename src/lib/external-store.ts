import { isServer } from "@solidjs/web";
import { type Accessor, createSignal, onSettled } from "solid-js";

export function fromExternalStore<T>(
  subscribe: (onChange: () => void) => () => void,
  get: () => T,
  server: T,
): Accessor<T> {
  if (isServer) return () => server;
  // 比べてから知らせないのは、外の値が同じオブジェクトのまま中身だけ変わることがあるため。
  // 値をそのまま渡さないのは、createSignal に関数を渡すと「派生する値」の形になるため
  const [value, setValue] = createSignal<T>(get() as Exclude<T, Function>, { equals: false });
  onSettled(() => {
    const unsubscribe = subscribe(() => setValue(() => get() as Exclude<T, Function>));
    setValue(() => get() as Exclude<T, Function>);
    return unsubscribe;
  });
  return value;
}
