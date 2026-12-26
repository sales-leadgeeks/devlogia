/** Paths and tags passed to `revalidatePath` and `revalidateTag` during the current test. */
export const cacheCalls: string[] = [];

/** Work handed to `after()`. It only runs when the test calls `runDeferredWork()`. */
export const deferredWork: Array<(() => unknown) | Promise<unknown>> = [];

export async function runDeferredWork() {
  for (const work of deferredWork.splice(0)) {
    await (typeof work === "function" ? work() : work);
  }
}
