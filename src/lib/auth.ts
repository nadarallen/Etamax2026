import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';

function getKey() {
    const secret = process.env.JWT_SECRET;
    if (!secret) {
        throw new Error('JWT_SECRET is not set');
    }

    return new TextEncoder().encode(secret);
}

export enum Role {
    STUDENT = 'STUDENT',
    CLUB_ADMIN = 'CLUB_ADMIN',
    SUPER_ADMIN = 'SUPER_ADMIN',
}

export interface SessionPayload {
    userId: string;
    role: Role;
    email: string;
    name: string;
}

export async function signToken(payload: SessionPayload) {
    return await new SignJWT({ ...payload })
        .setProtectedHeader({ alg: 'HS256' })
        .setIssuedAt()
        .setExpirationTime('2h') // Extended session for ease
        .sign(getKey());
}

export async function verifyToken(token: string): Promise<SessionPayload | null> {
    try {
        const { payload } = await jwtVerify(token, getKey());
        return payload as unknown as SessionPayload;
    } catch (error) {
        return null;
    }
}

export async function setSessionCookie(accessToken: string) {
    const cookieStore = await cookies();

    const isProduction = process.env.NODE_ENV === 'production';
    const isSecureProtocol = process.env.NEXT_PUBLIC_APP_URL?.startsWith('https://');

    cookieStore.set('session', accessToken, {
        httpOnly: true,
        secure: isProduction && isSecureProtocol, // Only secure if Prod AND Https
        sameSite: 'lax',
        path: '/',
        maxAge: 2 * 60 * 60, // 2 hours
    });
}

export async function clearSession() {
    const cookieStore = await cookies();
    cookieStore.delete('session');
    // cookieStore.delete('refresh');
}

export async function getSession() {
    const cookieStore = await cookies();
    const token = cookieStore.get('session')?.value;

    if (!token) return null;

    const payload = await verifyToken(token);
    if (!payload) return null;

    return {
        user: {
            id: payload.userId,
            email: payload.email,
            user_metadata: {
                role: payload.role,
                name: payload.name
            }
        },
        role: payload.role // backward compatibility for now
    };
}
