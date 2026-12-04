/**
 * Page painter queue (N-8②): one render in flight, current page first, one
 * frame between jobs. A cancelled or failing job must never wedge the queue.
 *
 *   node test/paint-queue.test.mjs
 */
import { createPaintQueue } from '../src/client/features/reader/paint-queue.js'

let checks = 0
let failures = 0
function ok(name, condition, detail) {
  checks += 1
  if (condition) {
    console.log(`PASS  ${name}`)
    return
  }
  failures += 1
  console.log(`FAIL  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
}

const tick = () => new Promise(resolve => { setTimeout(resolve, 0) })
const flush = async () => { for (let index = 0; index < 25; index += 1) await tick() }

function controllable() {
  const frames = []
  const schedule = () => new Promise(resolve => { frames.push(resolve) })
  return {
    frames,
    schedule,
    /** Resolve the frame the queue is waiting on, then let its job settle. */
    async next() {
      for (let index = 0; index < 50 && frames.length === 0; index += 1) await tick()
      const resolve = frames.shift()
      if (resolve !== undefined) resolve()
      await flush()
    },
  }
}

/* Ordering: the page nearest the reader runs first, one at a time. */
{
  const clock = controllable()
  const queue = createPaintQueue(clock.schedule)
  const order = []
  let active = 0
  let peak = 0
  const job = (priority, name) => ({
    priority,
    run: async () => {
      active += 1
      peak = Math.max(peak, active)
      order.push(name)
      await tick()
      active -= 1
    },
  })
  queue.push(job(4, 'far'))
  queue.push(job(0, 'current'))
  queue.push(job(2, 'near'))
  await tick()
  ok('the queue waits for a frame before the first render', order.length === 0 && clock.frames.length === 1)
  await clock.next()
  ok('the current page goes first', order.join(',') === 'current', order)
  await clock.next()
  await clock.next()
  ok('then near, then far', order.join(',') === 'current,near,far', order)
  ok('never more than one render in flight', peak === 1, peak)
  ok('the queue drains empty', queue.pending() === 0)
}

/* Cancelling a queued job skips it without touching the running one. */
{
  const clock = controllable()
  const queue = createPaintQueue(clock.schedule)
  const order = []
  const first = queue.push({ priority: 0, run: async () => { order.push('first') } })
  const second = queue.push({ priority: 1, run: async () => { order.push('second') } })
  queue.cancel(second)
  ok('a cancelled queued job leaves only the running one', queue.pending() === 1, queue.pending())
  await tick()
  await clock.next()
  ok('the cancelled job never runs', order.join(',') === 'first', order)
  ok('the running job still settled', first !== null)
}

/* A rejected job does not wedge the next one. */
{
  const clock = controllable()
  const queue = createPaintQueue(clock.schedule)
  const order = []
  queue.push({ priority: 0, run: async () => { throw new Error('boom') } })
  queue.push({ priority: 1, run: async () => { order.push('after') } })
  await tick()
  await clock.next()
  await clock.next()
  ok('a throwing render is swallowed and the next job runs', order.join(',') === 'after', order)
}

/* Disposing before the frame drops the in-flight-to-schedule job too. */
{
  const clock = controllable()
  const queue = createPaintQueue(clock.schedule)
  let ran = false
  queue.push({ priority: 0, run: async () => { ran = true } })
  await tick()
  queue.dispose()
  await clock.next()
  ok('dispose stops a job already waiting for its frame', ran === false)
  ok('dispose empties the queue', queue.pending() === 0)
}

/* Without an injected scheduler the default frame/timer still runs jobs. */
{
  const queue = createPaintQueue()
  const order = []
  queue.push({ priority: 0, run: async () => { order.push('timer') } })
  await flush()
  ok('the default scheduler runs in a bare Node process', order.join(',') === 'timer', order)
}

/* Unusable jobs are ignored instead of breaking the queue. */
{
  const queue = createPaintQueue(() => Promise.resolve())
  ok('a null job returns no handle', queue.push(null) === null)
  ok('a job without run returns no handle', queue.push({ priority: 0 }) === null)
}

console.log(`\n${checks} checks`)
if (failures > 0) {
  console.error(`PAINT QUEUE FAILED (${failures})`)
  process.exit(1)
}
console.log('paint queue ok')
