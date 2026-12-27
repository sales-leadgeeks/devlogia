import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, test, vi } from "vitest";

import { useAsyncData } from "@/lib/hooks/use-async-data";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

test("ignores a slow response that a newer request replaced", async () => {
  const slow = deferred<string>();
  const signals: AbortSignal[] = [];
  const loadSlow = (signal: AbortSignal) => {
    signals.push(signal);
    return slow.promise;
  };
  const loadFast = async () => "new";

  const { result, rerender } = renderHook(({ load }) => useAsyncData<string>(load), {
    initialProps: { load: loadSlow as (signal: AbortSignal) => Promise<string> },
  });
  expect(result.current.isLoading).toBe(true);

  rerender({ load: loadFast });
  await waitFor(() => expect(result.current.data).toBe("new"));
  expect(signals[0].aborted).toBe(true);

  await act(async () => slow.resolve("old"));
  expect(result.current.data).toBe("new");
});

test("keeps the last data next to the error and recovers on reload", async () => {
  const load = vi
    .fn<(signal: AbortSignal) => Promise<number>>()
    .mockResolvedValueOnce(1)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(2);
  const { result } = renderHook(() => useAsyncData(load));
  await waitFor(() => expect(result.current.data).toBe(1));

  act(() => result.current.reload());
  await waitFor(() => expect(result.current.error).toBe("offline"));
  expect(result.current).toMatchObject({ data: 1, isLoading: false });

  act(() => result.current.reload());
  await waitFor(() => expect(result.current.data).toBe(2));
  expect(result.current.error).toBeNull();
});

test("loads nothing for null", () => {
  const { result } = renderHook(() => useAsyncData(null));
  expect(result.current).toMatchObject({ data: null, error: null, isLoading: false });
});
