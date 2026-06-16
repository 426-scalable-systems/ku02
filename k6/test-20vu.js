// KU 02 — k6 load test: 20 virtual users
//
// Run with: k6 run k6/test-20vu.js

import http from "k6/http";
import { sleep } from "k6";

export const options = {
  vus: 20,
  duration: "30s",
  summaryTrendStats: ["avg", "min", "med", "max", "p(90)", "p(95)", "p(99)"],
};

export default function () {
  http.get("http://localhost:3000/process");
  sleep(0.1);
}
