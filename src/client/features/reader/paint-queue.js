/**
 * One-at-a-time page painter.
 *
 * Every page canvas used to start `pdf.js`'s render the moment its effect ran.
 * A fast scroll mounts several pages at once, so five or nine renders competed
 * on the main thread and the visible page's frame slipped behind them. This
 * queue keeps one render in flight, yields a frame between jobs, and takes the
 * page nearest the reader first (smaller `priority` wins).
 *
 * The queue is deliberately framework-free so the ordering rules can be tested
 * without a browser: `createPaintQueue(schedule)` accepts the frame scheduler.
 *
 * @module dsh-pdf-workbench/client/features/reader/paint-queue
 */

    /**
     * Wait for the next animation frame. Falls back to a timer where there is no
     * `window` (tests, a detached document).
     * @returns {Promise<void>} resolves on the next frame.
     */
    function nextFrame() {
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        return new Promise(resolve => { window.requestAnimationFrame(() => resolve()) })
      }
      return new Promise(resolve => { setTimeout(resolve, 0) })
    }

    /**
     * Build a painter queue.
     * @param {() => Promise<void>} [schedule] - frame boundary between jobs.
     * @returns {{ push: Function, cancel: Function, dispose: Function, pending: Function }} the queue.
     */
    function createPaintQueue(schedule) {
      const wait = typeof schedule === 'function' ? schedule : nextFrame
      const queue = []
      let painting = false
      let disposed = false

      const drain = async () => {
        if (painting) return
        painting = true
        try {
          while (!disposed && queue.length > 0) {
            // Wait for the frame first, then choose: the pages mounted by the
            // same scroll tick all land during that frame, so the nearest one
            // gets the slot instead of whichever effect ran first.
            await wait()
            if (disposed) break
            queue.sort((left, right) => left.priority - right.priority)
            while (queue.length > 0 && queue[0].cancelled === true) queue.shift()
            const entry = queue.shift()
            if (entry === undefined) continue
            try {
              await entry.run()
            } catch {
              // A rejected render must not wedge the painter; the page effect
              // reports its own error and the next job proceeds.
            }
          }
        } finally {
          painting = false
        }
      }

      return {
        /**
         * Queue one render. A job is `{ priority, run }`; smaller priority first.
         * @param {{ priority?: number, run: () => Promise<void> }} job - the render.
         * @returns {object | null} a handle for `cancel`, or null when unusable.
         */
        push(job) {
          if (disposed || job === null || typeof job !== 'object' || typeof job.run !== 'function') return null
          const priority = Number(job.priority)
          const entry = { priority: Number.isFinite(priority) ? priority : 0, cancelled: false, run: job.run }
          queue.push(entry)
          if (!painting) void drain()
          return entry
        },
        /**
         * Drop a queued job and mark it so a job already being scheduled is skipped.
         * @param {object | null} entry - the handle `push` returned.
         * @returns {void}
         */
        cancel(entry) {
          if (entry === null || entry === undefined) return
          entry.cancelled = true
          const at = queue.indexOf(entry)
          if (at >= 0) queue.splice(at, 1)
        },
        /** Forget pending jobs (the viewer is going away). */
        dispose() {
          disposed = true
          queue.length = 0
        },
        /** How many jobs are still waiting (for tests/diagnostics). */
        pending() {
          return queue.length
        },
      }
    }

export {
  createPaintQueue,
  nextFrame,
}
