import http from 'k6/http';
import { check } from 'k6';

const targetUrl = __ENV.TARGET_URL || 'https://touchpoints-staging.app.cloud.gov/touchpoints/d18fbaa2.js';
const useCacheBust = (__ENV.CACHE_BUST || 'false').toLowerCase() === 'true';
const targetRps = Number(__ENV.TARGET_RPS || '10');
const duration = __ENV.TEST_DURATION || '5m';
const preAllocatedVUs = Number(__ENV.PREALLOCATED_VUS || String(Math.max(10, targetRps * 2)));
const maxVUs = Number(__ENV.MAX_VUS || String(Math.max(preAllocatedVUs, targetRps * 5)));
const abortDelay = __ENV.ABORT_DELAY || '30s';

export const options = {
  scenarios: {
    constant_rps: {
      executor: 'constant-arrival-rate',
      rate: targetRps,
      timeUnit: '1s',
      duration,
      preAllocatedVUs,
      maxVUs,
    },
  },
  thresholds: {
    http_req_failed: [
      { threshold: 'rate<0.01', abortOnFail: true, delayAbortEval: abortDelay },
    ],
    http_req_duration: [
      { threshold: 'p(95)<1000', abortOnFail: true, delayAbortEval: abortDelay },
      { threshold: 'p(99)<2000', abortOnFail: true, delayAbortEval: abortDelay },
    ],
  },
};

function buildUrl() {
  if (!useCacheBust) {
    return targetUrl;
  }

  const separator = targetUrl.includes('?') ? '&' : '?';
  return `${targetUrl}${separator}nocache=${__VU}-${__ITER}-${Date.now()}`;
}

export default function () {
  const response = http.get(buildUrl(), {
    headers: {
      'Cache-Control': 'no-cache',
      Pragma: 'no-cache',
    },
  });

  check(response, {
    'status is 200': (res) => res.status === 200,
    'body is not empty': (res) => typeof res.body === 'string' && res.body.length > 0,
    'content-type is javascript': (res) =>
      String(res.headers['Content-Type'] || '').includes('application/javascript'),
  });
}
