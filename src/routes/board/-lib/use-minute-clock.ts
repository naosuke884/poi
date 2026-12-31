import { type Accessor, createSignal, onSettled } from "solid-js";

/**
 * 今の時刻 (epoch ミリ秒) を、分が変わるたびに進める。板を開いたまま 0 時を過ぎたときにピンを外し、
 * 棚のタイマーを減らすのに使う。
 * 画面に戻ってきたときにも読み直す: 裏にある間はタイマーが間引かれ、0 時を過ぎても進んでいないことがある。
 * 返す sync は、今の時刻をすぐに読み直す (押した今から決めた時刻を、最大 1 分遅れた時刻と比べないように)
 */
export function useMinuteClock(): [now: Accessor<number>, sync: () => void] {
  const [now, setNow] = createSignal(Date.now());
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
