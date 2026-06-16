// KU 02 — Core Concepts: APIs, Latency, Reliability, and Percentiles
//
// This server exists so you have something real to load test. You do not
// need to understand every line to complete the activity. Read the comments
// if you are curious, but the important part is what happens when you run
// k6 against it, not the code itself.
//
// Design summary: a fixed-size worker pool processes requests one at a time
// per slot. Requests that cannot get a slot wait in a bounded queue. If the
// queue is full, the request is rejected immediately with a 503. If a
// request waits too long in the queue, it times out with a 504 instead of
// completing. This is what produces the three states described in the
// instructor introduction: healthy (everyone gets a slot quickly), struggling
// (the queue is filling up and wait times are climbing faster than VU count),
// and failing (the queue is full and timeouts/rejections start appearing in
// the error rate).

import express from "express";
const app = express();
const PORT = 3000;

// EXPERIMENT
// This constant controls how long the simulated work inside /process takes,
// in milliseconds. It is the "typical" processing time once a request has a
// worker slot, before any random jitter is added below. Step 5 of the
// activity asks you to change this value, restart the server, and re-run
// the 50-VU test to see how a single variable change shows up in your k6
// output.
//
// Try changing this to 200 and compare your new p99 against the one you
// recorded at the default value. A higher value means each worker holds its
// slot longer, which means the queue drains more slowly and backs up sooner.
const BASE_PROCESSING_MS = 80;

// Fixed-size worker pool. This is the service's real capacity: only this
// many requests can be actively processed at once. Everything else has to
// wait or get rejected. Sized so that 5 and 20 VUs stay comfortably healthy,
// 50 VUs pushes the queue and produces real wait-time growth, and 100 VUs
// overflows the queue and produces real rejections.
const MAX_CONCURRENT = 15;

// Bounded queue. Requests that cannot get a worker slot wait here instead of
// failing immediately, up to this many at once. This is sized so that 50
// concurrent users mostly wait rather than get rejected (the "struggling"
// state), while 100 concurrent users overflow it and start seeing real
// rejections (the "failing" state).
const MAX_QUEUE = 60;

// A request that waits longer than this in the queue gives up and the
// server returns a 504 instead of letting the wait grow without bound. This
// is what produces real entries in http_req_failed at high load, rather
// than just very large latency numbers.
const QUEUE_TIMEOUT_MS = 2000;

// When the queue is full, the server rejects the request, but only after a
// short delay rather than instantly. Without this, a client that gets
// rejected immediately retries immediately, which floods an already
// overloaded server with even more requests per second than it received
// before. A small delay here keeps rejected requests from making the
// overload worse.
const REJECTION_DELAY_MS = 150;

let activeRequests = 0;
const waitQueue = [];

function acquireSlot() {
  return new Promise((resolve, reject) => {
    if (activeRequests < MAX_CONCURRENT) {
      activeRequests++;
      resolve();
      return;
    }

    if (waitQueue.length >= MAX_QUEUE) {
      setTimeout(() => reject(new Error("queue_full")), REJECTION_DELAY_MS);
      return;
    }

    const entry = { resolve, timedOut: false };

    entry.timer = setTimeout(() => {
      entry.timedOut = true;
      const idx = waitQueue.indexOf(entry);
      if (idx !== -1) waitQueue.splice(idx, 1);
      reject(new Error("queue_timeout"));
    }, QUEUE_TIMEOUT_MS);

    waitQueue.push(entry);
  });
}

function releaseSlot() {
  activeRequests--;

  while (waitQueue.length > 0 && activeRequests < MAX_CONCURRENT) {
    const entry = waitQueue.shift();
    if (entry.timedOut) continue;
    clearTimeout(entry.timer);
    activeRequests++;
    entry.resolve();
  }
}

// Simulated work: a base processing time plus random jitter, occasionally
// with a long-tail spike. This produces real spread between p50 and p99
// even for requests that get a worker slot immediately. Combined with queue
// wait time, this is what makes p95 and p99 diverge from each other, not
// just from p50, as load increases.
function simulateWork() {
  return new Promise((resolve) => {
    const jitter = Math.random() * BASE_PROCESSING_MS * 0.5;
    const longTailChance = Math.random();
    let duration = BASE_PROCESSING_MS + jitter;

    // Roughly 3% of requests take a disproportionately long time, even with
    // a free worker slot. This is the long tail you read about in the
    // preparatory work: rare per request, but a regular occurrence once you
    // are sending enough requests per second.
    if (longTailChance < 0.03) {
      duration += BASE_PROCESSING_MS * 8;
    }

    setTimeout(resolve, duration);
  });
}

app.get("/process", async (req, res) => {
  const queuedAt = Date.now();

  try {
    await acquireSlot();
  } catch (err) {
    if (err.message === "queue_full") {
      // Healthy/struggling/failing: this is the failing state. The server
      // has no room left to even wait, so it rejects immediately rather
      // than accept work it cannot get to.
      res.status(503).json({ status: "error", reason: "queue_full" });
    } else {
      // The request waited in the queue longer than QUEUE_TIMEOUT_MS and
      // gave up. This also counts toward http_req_failed in k6.
      res.status(504).json({ status: "error", reason: "queue_timeout" });
    }
    return;
  }

  const waitedMs = Date.now() - queuedAt;

  try {
    await simulateWork();
    res.json({
      status: "ok",
      waitedMs,
      timestamp: new Date().toISOString(),
    });
  } finally {
    releaseSlot();
  }
});

app.get("/health", (req, res) => {
  res.json({ status: "healthy" });
});

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
