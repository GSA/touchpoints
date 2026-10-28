# Performance Optimization: S3 Pre-rendering vs Redis Caching

## Context

The `touchpoints#show` endpoint consumes 96% of application time. This document compares two architectural approaches to optimize this endpoint.

## S3 Pre-rendered Approach (Render-on-Write)

### How it would work:
1. Admin updates a form
2. After save, trigger a job to render the JS template
3. Upload the rendered JS to S3 as `forms/{short_uuid}.js`
4. Client requests go directly to S3 (or through CloudFront CDN)
5. Rails app is **completely bypassed** for most requests

### Pros:
- ✅ **Eliminates Rails entirely from the hot path** - requests served by S3/CloudFront (ultra-fast, globally distributed)
- ✅ **Scales infinitely** - S3 handles millions of requests without breaking a sweat
- ✅ **Lower infrastructure costs** - fewer Rails dynos/pods needed
- ✅ **Better caching** - browsers can cache JS for longer (immutable URLs with versioning)
- ✅ **You already have S3 configured** (CarrierWave is set up)
- ✅ **No Redis dependency** for this feature

### Cons:
- ⚠️ **Can't increment counter on each request** - you'd lose `survey_form_activations` tracking (unless you use client-side beacon)
- ⚠️ **Routing complexity** - need to decide: redirect from Rails to S3, or use S3 directly?
- ⚠️ **Slightly more complex invalidation** - need to ensure S3 upload succeeds before marking form as updated
- ⚠️ **Initial complexity** - need to build the upload mechanism

### Counter Tracking Options with S3:
1. **Client-side beacon**: JS calls back to Rails endpoint after load (async, doesn't slow page)
2. **CloudFront logs**: Parse S3/CloudFront access logs to count requests (batch job)
3. **Skip tracking**: Accept that you won't have perfect activation counts

## Redis Caching Approach (Render-on-Read)

### How it works:
1. First request: Rails renders JS, stores in Redis, returns to client
2. Subsequent requests: Rails fetches from Redis, returns to client
3. All requests still go through Rails

### Pros:
- ✅ **Simpler to implement** - just add caching layer
- ✅ **Counter tracking preserved** - can still increment on every request
- ✅ **No routing changes** - everything stays in Rails
- ✅ **You already have Redis** (Sidekiq requires it)

### Cons:
- ❌ **Rails still in the hot path** - every request hits your app servers
- ❌ **Limited by Rails capacity** - need to scale Rails horizontally
- ❌ **Redis is single point of failure** - cache misses hit database
- ❌ **Higher infrastructure costs** - need more Rails capacity for traffic spikes

## Recommendation: Hybrid Approach

Given that you're spending 96% of time in this endpoint, I recommend:

### Phase 1: S3 Pre-rendering (Biggest Win)
```
Client → CDN/S3 → Rendered JS (no Rails!)
```
- Serve the JS directly from S3/CloudFront
- Add a client-side beacon for counter tracking
- **Expected improvement: 95%+ reduction in Rails load**

### Phase 2: Redis for fallback/admin previews
- Keep Redis caching for admin preview functionality
- Fallback to Rails if S3 object doesn't exist

### Implementation Architecture:

```ruby
# After form update:
after_commit :upload_js_to_s3, if: :should_regenerate_js?

def upload_js_to_s3
  RenderFormJsJob.perform_async(id)  # Sidekiq job
end

# RenderFormJsJob
def perform(form_id)
  form = Form.find(form_id)
  js_content = form.touchpoints_js_string
  
  # Upload to S3
  s3 = Aws::S3::Client.new
  s3.put_object(
    bucket: ENV['S3_AWS_BUCKET_NAME'],
    key: "forms/#{form.short_uuid}.js",
    body: js_content,
    content_type: 'application/javascript',
    cache_control: 'public, max-age=3600'
  )
end
```

### Routing Strategy:

**Option A: Direct S3 URLs** (cleanest)
- Change embed code to point to: `https://cdn.touchpoints.gov/forms/{uuid}.js`
- No Rails involvement at all

**Option B: Redirect** (backward compatible)
- Keep `/touchpoints/{id}.js` route
- Rails redirects to S3 URL
- Still reduces load (redirect is cheap)

## Bottom Line

**S3 approach is architecturally superior** for this use case because:
1. The JS content is **static and cacheable** 
2. You have **high read-to-write ratio** (forms don't change often, but JS is loaded millions of times)
3. You want to **reduce Rails load by 96%**

## Performance Bottlenecks Identified

### 1. N+1 Query Problem in `ordered_questions`
The `ordered_questions` method (form.rb:952-958) has a critical N+1 issue:
```ruby
def ordered_questions
  array = []
  form_sections.each do |section|
    array.concat(section.questions.entries)  # N+1: one query per section!
  end
  array
end
```

### 2. Missing Eager Loading in Controller
The `set_touchpoint` method doesn't eager-load associations needed by `touchpoints_js_string`.

### 3. Expensive View Rendering
Every request renders a Rails partial (`components/widget/fba.js.erb`) which instantiates a controller with mock request.

### 4. Duplicate `render_widget_css` method
The method is defined twice (lines 369 and 375) - a code smell.

### 5. No caching of the JS output
While FormCache exists and caches form data, the **generated JavaScript isn't cached**.

## Next Steps

Choose an implementation approach:
1. **Implement the S3 render-on-write approach** (recommended)
2. **Start with Redis caching** (simpler, faster to test)
3. **Build both** (S3 primary, Redis fallback)
