import { timingSafeEqual } from 'crypto';
import { NextRequest } from 'next/server';

export function isAuthorizedCronRequest(req: NextRequest): boolean {
    const secret = process.env.CRON_SECRET;
    if (!secret) return false;

    const authorization = req.headers.get('authorization');
    if (!authorization) return false;

    const expected = Buffer.from(`Bearer ${secret}`);
    const provided = Buffer.from(authorization);
    if (expected.length !== provided.length) return false;

    return timingSafeEqual(expected, provided);
}
