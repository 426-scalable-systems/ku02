// KU 02 — k6 load test: 100 virtual users
//
// This is the highest load level in the activity. You should expect to see
// clear signs of strain here even if earlier levels looked healthy.
//
// Run with: k6 run k6/test-100vu.js

import http from "k6/http";
import { sleep } from "k6";

export const options = {
  vus: 100,
  duration: "30s",
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
};

export default function () {
  http.get("http://localhost:3000/process");
  sleep(0.1);
}
