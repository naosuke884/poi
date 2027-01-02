import { type Accessor, createSignal } from "solid-js";

export type FigureTurn = {
  mayPlay: Accessor<boolean>;
  onInViewChange: (inView: boolean) => void;
  onDone: () => void;
};

type FigureState = { inView: boolean; done: boolean };

// 見えている図を同時に動かさないのは、大きい画面では 2 つの図が同時に見え、上の図を見ている間に下の図が終わってしまうため
export function useFigureSequence(count: number): FigureTurn[] {
  const [states, setStates] = createSignal<FigureState[]>(
    Array.from({ length: count }, () => ({ inView: false, done: false })),
  );
  const update = (index: number, patch: Partial<FigureState>) => {
    setStates((prev) => prev.map((state, i) => (i === index ? { ...state, ...patch } : state)));
  };
  return Array.from({ length: count }, (_, index) => ({
    mayPlay: () => {
      const all = states();
      return all[index].inView && !all.slice(0, index).some((above) => above.inView && !above.done);
    },
    onInViewChange: (inView: boolean) => update(index, { inView }),
    onDone: () => update(index, { done: true }),
  }));
}
