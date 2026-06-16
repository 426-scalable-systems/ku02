// KU 02 — k6 load test: 5 virtual users
//
// This is your healthy baseline. At this load level the service should be
// comfortable: p50 and p99 should sit close together, and the error rate
// should be 0%.
//
// Run with: k6 run k6/test-5vu.js

import http from "k6/http";
import { sleep } from "k6";

export const options = {
  vus: 5,
  duration: "30s",
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
};

export default function () {
  http.get("http://localhost:3000/process");
  sleep(0.1);
}
