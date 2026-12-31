import http from 'k6/http';
import { check } from 'k6';

// Start with 5 RPS, then inspect metrics between runs at 10, 20, 40, 60, and 83:
// k6 run -e TARGET_RPS=5 -e TEST_DURATION=2m scripts/load-touchpoints-js.js
// Use TARGET_URL for a designated staging test form. Each request increments its
// activation counter. CACHE_BUST helps bypass intermediaries, not Rails caching;
// confirm origin traffic in app logs. This tests one hot form, not a traffic mix.
function positiveInteger(name, fallback) {
  const raw = __ENV[name] === undefined ? String(fallback) : __ENV[name];
  const value = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function durationSetting(name, fallback) {
  const value = __ENV[name] === undefined ? fallback : __ENV[name];
  // Accept positive integer seconds or minutes; keep configuration predictable.
  if (!/^[1-9][0-9]*(s|m)$/.test(value)) {
    throw new Error(`${name} must be positive integer seconds or minutes (e.g. 30s or 2m)`);
  }
  return value;
}

const targetUrl = __ENV.TARGET_URL || 'https://touchpoints-staging.app.cloud.gov/touchpoints/b41aa2c4.js';
if (!/^https:\/\/[^\s/?#@:]+(?::[0-9]+)?\/touchpoints\/[^\s/?#]+\.js(?:\?[^\s#]*)?$/.test(targetUrl)) {
  throw new Error('TARGET_URL must be an HTTPS widget .js URL without credentials or a fragment');
}
const cacheBust = (__ENV.CACHE_BUST === undefined ? 'false' : __ENV.CACHE_BUST).toLowerCase();
if (!['true', 'false'].includes(cacheBust)) {
  throw new Error('CACHE_BUST must be true or false');
}
const useCacheBust = cacheBust === 'true';
const targetRps = positiveInteger('TARGET_RPS', 5);
const duration = durationSetting('TEST_DURATION', '5m');
const preAllocatedVUs = positiveInteger('PREALLOCATED_VUS', Math.max(10, targetRps * 2));
const maxVUs = positiveInteger('MAX_VUS', Math.max(preAllocatedVUs, targetRps * 5));
if (maxVUs < preAllocatedVUs) {
  throw new Error('MAX_VUS must be at least PREALLOCATED_VUS');
}
const abortDelay = durationSetting('ABORT_DELAY', '30s');
const requestTimeout = durationSetting('REQUEST_TIMEOUT', '10s');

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
    // Provisional guardrails, not agreed production acceptance criteria.
    checks: [
      { threshold: 'rate==1', abortOnFail: true, delayAbortEval: abortDelay },
    ],
    dropped_iterations: ['count==0'],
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
    redirects: 0,
    timeout: requestTimeout,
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
