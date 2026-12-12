/**
 * Coordinates async session resolution so concurrent auth events for the same
 * token share one lookup and stale/invalidated responses cannot overwrite
 * newer account state.
 */
export function createSessionSyncCoordinator<TSession, TResult>(options: {
  resolve: (session: TSession) => Promise<TResult>
  apply: (result: TResult) => Promise<void> | void
}) {
  let seq = 0
  let pending: { token: string | null; promise: Promise<TResult> } | null = null

  function run(
    session: TSession,
    token: string | null,
    runOptions?: { force?: boolean }
  ): Promise<TResult> {
    if (!runOptions?.force && pending && pending.token === token) {
      return pending.promise
    }

    const mySeq = ++seq
    const promise = (async (): Promise<TResult> => {
      const result = await options.resolve(session)
      if (mySeq === seq) {
        await options.apply(result)
      }
      return result
    })().finally(() => {
      if (pending?.promise === promise) {
        pending = null
      }
    })

    pending = { token, promise }
    return promise
  }

  function invalidate(): void {
    seq += 1
    pending = null
  }

  return { run, invalidate }
}
