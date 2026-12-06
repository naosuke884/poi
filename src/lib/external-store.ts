import { isServer } from "@solidjs/web";
import { type Accessor, createSignal, onSettled } from "solid-js";

/**
 * 外の仕組み (購読できる値) を Solid の値として読む (React の useSyncExternalStore の代わり)。
 * 描いている間は購読し、消えたら購読をやめる。server は Node で描くとき (プリレンダー) の値
 */
export function fromExternalStore<T>(
  subscribe: (onChange: () => void) => () => void,
  get: () => T,
  server: T,
): Accessor<T> {
  if (isServer) return () => server;
  // equals: false: 外の値が同じオブジェクトのまま中身だけ変わることがあるので、比べずに知らせる。
  // createSignal に関数を渡すと「派生する値」の形になるので、値は関数を返す形で書く
  const [value, setValue] = createSignal<T>(get() as Exclude<T, Function>, { equals: false });
  onSettled(() => {
    const unsubscribe = subscribe(() => setValue(() => get() as Exclude<T, Function>));
    // 最初に読んでから購読を始めるまでの間の変化を拾う
    setValue(() => get() as Exclude<T, Function>);
    return unsubscribe;
  });
  return value;
}
