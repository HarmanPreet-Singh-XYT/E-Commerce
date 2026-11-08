import { timingSafeEqual } from 'crypto';
import { Request, Response, NextFunction } from 'express';

const API_SECRET = process.env.API_SECRET as string;

/** Constant-time comparison so the shared secret can't be recovered byte by byte from response timing. */
const matches = (given: string, expected: string): boolean => {
    const a = Buffer.from(given);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
};

/** True when the request carries the shared secret, i.e. it comes from our own Next.js server. */
export const hasValidSecret = (req: Request): boolean => {
    const secret = req.headers['x-api-secret'];
    return !!API_SECRET && typeof secret === 'string' && matches(secret, API_SECRET);
};

function authenticateToken(req: Request, res: Response, next: NextFunction) {
    const secret = req.headers['x-api-secret'];

    if (!API_SECRET || typeof secret !== 'string' || !matches(secret, API_SECRET)) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    next();
}

export default authenticateToken;
