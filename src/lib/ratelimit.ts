import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

const isRedisConfigured = process.env.UPSTASH_REDIS_REST_URL &&
    !process.env.UPSTASH_REDIS_REST_URL.includes('your-redis-url');

export const bypassCheckLimiter = isRedisConfigured
    ? new Ratelimit({
        redis: Redis.fromEnv(),
        limiter: Ratelimit.slidingWindow(5, '1 m'),
        analytics: true,
        prefix: 'bypass-check',
    })
    : { limit: (_identifier: string) => Promise.resolve({ success: true }) };
