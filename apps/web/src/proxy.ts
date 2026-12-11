import { NextResponse, type NextRequest } from 'next/server';

/**
 * Shared-password gate (HTTP basic auth, any username). Skipped in `next dev` when SITE_PASSWORD
 * is unset; a production server without a password refuses to serve anything.
 */
export function proxy(req: NextRequest) {
  const password = process.env.SITE_PASSWORD;
  if (!password) {
    return process.env.NODE_ENV === 'production'
      ? new NextResponse('SITE_PASSWORD is not configured', { status: 503 })
      : NextResponse.next();
  }

  const header = req.headers.get('authorization') ?? '';
  if (header.startsWith('Basic ')) {
    const decoded = atob(header.slice(6));
    const given = decoded.slice(decoded.indexOf(':') + 1);
    if (given === password) return NextResponse.next();
  }
  return new NextResponse('Password required', {
    status: 401,
    headers: { 'WWW-Authenticate': 'Basic realm="dota2-meta", charset="UTF-8"' },
  });
}

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'] };
