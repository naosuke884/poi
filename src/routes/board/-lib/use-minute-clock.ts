import { type Accessor, createSignal, onSettled } from "solid-js";

export function useMinuteClock(): [now: Accessor<number>, sync: () => void] {
  const [now, setNow] = createSignal(Date.now());
  // 分の変わり目を待たずに読み直す sync を返すのは、押した今から決めた時刻を、最大 1 分遅れた時刻と比べないため
  const sync = () => setNow(Date.now());
  onSettled(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const current = Date.now();
      setNow(current);
      clearTimeout(timer);
      // setInterval にしないのは、間引かれて遅れた分がたまり、分の変わり目からずれていくため
      timer = setTimeout(tick, 60_000 - (current % 60_000));
    };
    // タイマーだけに任せず画面に戻ってきたときにも読み直すのは、裏にある間はタイマーが間引かれ、
    // 0 時を過ぎても進んでいないことがあるため
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  });
  return [now, sync];
}
