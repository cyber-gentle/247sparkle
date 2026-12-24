import { NextRequest, NextResponse } from 'next/server';
import { verifyToken, cookieNameForRole, USER_ROLES } from '@/lib/auth';
import { isAllowedOrigin } from '@/lib/api-auth';

type Role = 'CUSTOMER' | 'RIDER' | 'PARTNER' | 'ADMIN';

function requiredApiRoles(pathname: string, method: string): readonly Role[] | null {
  if (pathname.startsWith('/api/admin/')) return ['ADMIN'];
  if (pathname.startsWith('/api/customer/')) return ['CUSTOMER'];
  if (pathname.startsWith('/api/partner/')) return ['PARTNER'];
  if (pathname.startsWith('/api/rider/') || pathname.startsWith('/api/riders/')) return ['RIDER'];
  if (pathname.startsWith('/api/orders/') && pathname.endsWith('/status'))
    return ['RIDER', 'ADMIN'];
  if (pathname.startsWith('/api/orders/') && pathname.endsWith('/pay'))
    return ['CUSTOMER', 'ADMIN'];
  if (pathname === '/api/orders') return ['CUSTOMER', 'ADMIN'];
  if (pathname.startsWith('/api/orders/')) return ['CUSTOMER', 'RIDER', 'PARTNER', 'ADMIN'];
  if (pathname.startsWith('/api/payment/verify/')) return ['CUSTOMER', 'ADMIN'];
  if (pathname === '/api/pricing' && method !== 'GET') return ['ADMIN'];
  if (pathname.startsWith('/api/certificates/customer')) return ['CUSTOMER', 'ADMIN'];
  if (pathname === '/api/certificates' || pathname.startsWith('/api/certificates/')) {
    if (pathname.startsWith('/api/certificates/verify') || pathname.includes('/download')) {
      return null;
    }
    return ['ADMIN'];
  }
  if (
    pathname.startsWith('/api/quotations/') ||
    (pathname === '/api/quotations' && method === 'GET')
  ) {
    return ['ADMIN'];
  }

  return null;
}

// Routes a user may visit WITHOUT being authenticated (no auth_token cookie).
const publicRoutes = [
  '/',
  '/homepage',
  '/services',
  '/how-it-works',
  '/become-a-partner',
  '/business-solutions',
  '/why-choose-us',
  '/about',
  '/faqs',
  '/policies',
  '/contact',
  '/verify',
  '/customer/login',
  '/customer/signup',
  '/rider/login',
  '/rider/signup',
  '/partner/login',
  '/partner/signup',
  '/admin/login',
  '/forgot-password',
  '/reset-password',
];

// Always allow the logout endpoint — it clears the cookie regardless of token state.
const logoutPath = '/api/auth/logout';

// API paths whose primary action is public. These are allowed through without a
// token, but the middleware STILL verifies any token that is present and sets
// the x-user-* headers — so admin-gated verbs on the same path (e.g. GET
// /api/quotations) can enforce role checks inside the route handler.
const publicApiRoutes = [
  '/api/auth', // login/signup flows must be reachable without a session (rate-limited above)
  '/api/banks', // public Nigerian bank list and account resolution for signup/profile
  '/api/contact', // public contact message submission
  '/api/upload', // signup photos; the handler restricts folders, size and rate
  '/api/quotations', // POST (contact form) is public; GET is admin-gated in the handler
  '/api/certificates/verify', // public certificate lookup (no login required)
  '/api/pricing', // public price list for the booking flow
  '/api/testimonials', // public: approved list for the homepage + submissions (admin-moderated)
  '/api/payment/webhook', // Paystack server-to-server; authenticated via HMAC signature in the handler
  '/api/cron', // schedulers (Render cron); the handler checks CRON_SECRET or an admin session
  '/api/telemetry', // error reports from any page; booking steps need a customer session
  '/api/health', // public liveness probe; exposes no database state
  '/api/readiness', // public readiness probe; returns generic dependency state only
];

const isPublicPath = (pathname: string) => {
  if (pathname === logoutPath) return true;

  const checkRoute = (route: string) => {
    if (route === '/') {
      return pathname === '/';
    }
    return pathname === route || pathname.startsWith(route + '/');
  };

  return publicRoutes.some(checkRoute) || publicApiRoutes.some(checkRoute);
};

// Browser routes that require a session. Anything else that is not public is
// left to Next.js routing so unknown URLs render the 404 page instead of being
// bounced to a login screen.
const protectedPagePrefixes = ['/customer/', '/rider/', '/partner/', '/admin/'];
// Route hosts that re-export portal pages but don't share their prefix:
// /customer/dashboard re-exports /customer-dashboard, /admin/dashboard
// re-exports /admin-dashboard. Without these entries the hosts are public.
const protectedPagePaths = ['/admin-dashboard', '/customer-dashboard'];

const isProtectedPage = (pathname: string) =>
  protectedPagePaths.includes(pathname) ||
  protectedPagePrefixes.some((prefix) => pathname.startsWith(prefix));

// A non-public request is only forced through auth when it targets an API route
// or a portal page; unknown browser paths fall through to the 404 handler.
const requiresSession = (pathname: string, isApiRoute: boolean) =>
  !isPublicPath(pathname) && (isApiRoute || isProtectedPage(pathname));

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isApiRoute = pathname.startsWith('/api/');

  // Pick the role-specific cookie that matches the requested path.
  // Falls back to the legacy auth_token for backwards compatibility.
  function getToken(): string | undefined {
    if (pathname.startsWith('/customer/') || pathname.startsWith('/customer-dashboard')) {
      return request.cookies.get(cookieNameForRole('CUSTOMER'))?.value;
    }
    if (pathname.startsWith('/rider/')) {
      return request.cookies.get(cookieNameForRole('RIDER'))?.value;
    }
    if (pathname.startsWith('/partner/')) {
      return request.cookies.get(cookieNameForRole('PARTNER'))?.value;
    }
    if (pathname.startsWith('/admin/') || pathname.startsWith('/admin-dashboard')) {
      return request.cookies.get(cookieNameForRole('ADMIN'))?.value;
    }
    // For API routes, if referer is present, prefer the cookie matching the origin portal
    const referer = request.headers.get('referer');
    if (referer) {
      try {
        const refPath = new URL(referer).pathname;
        if (refPath.startsWith('/rider/')) {
          const val = request.cookies.get(cookieNameForRole('RIDER'))?.value;
          if (val) return val;
        }
        if (refPath.startsWith('/partner/')) {
          const val = request.cookies.get(cookieNameForRole('PARTNER'))?.value;
          if (val) return val;
        }
        if (refPath.startsWith('/admin/') || refPath.startsWith('/admin-dashboard')) {
          const val = request.cookies.get(cookieNameForRole('ADMIN'))?.value;
          if (val) return val;
        }
        if (refPath.startsWith('/customer/') || refPath.startsWith('/customer-dashboard')) {
          const val = request.cookies.get(cookieNameForRole('CUSTOMER'))?.value;
          if (val) return val;
        }
      } catch {
        // ignore malformed referer
      }
    }
    // API routes and public paths: try all role cookies then legacy.
    for (const role of USER_ROLES) {
      const val = request.cookies.get(cookieNameForRole(role))?.value;
      if (val) return val;
    }
    return request.cookies.get('auth_token')?.value;
  }

  const token = getToken();

  // API routes expect a JSON 401 (not an HTML redirect) so fetch callers can
  // react to it — e.g. by routing to the portal login page.
  const unauthorized = () => {
    if (isApiRoute) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (pathname.startsWith('/rider/'))
      return NextResponse.redirect(new URL('/rider/login', request.url));
    if (pathname.startsWith('/partner/'))
      return NextResponse.redirect(new URL('/partner/login', request.url));
    if (pathname.startsWith('/admin/') || pathname.startsWith('/admin-dashboard'))
      return NextResponse.redirect(new URL('/admin/login', request.url));
    return NextResponse.redirect(new URL('/customer/login', request.url));
  };

  // Always try to decode the token so we can attach the user identity to the
  // request headers for downstream handlers — even on public routes (a logged-in
  // admin hitting GET /api/quotations needs the x-user-role header to be set).
  let payload = null;
  if (token) {
    try {
      payload = await verifyToken(token);
    } catch {
      payload = null;
    }
  }

  // A present-but-invalid token means the session is stale. For protected
  // routes that's an auth failure; for public paths (including /api/auth login
  // endpoints) we treat the caller as anonymous — otherwise an expired cookie
  // would lock users out of logging back in.
  if (token && !payload && requiresSession(pathname, isApiRoute)) {
    return unauthorized();
  }

  if (!payload && requiresSession(pathname, isApiRoute)) {
    return unauthorized();
  }

  if (isApiRoute && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) {
    if (pathname !== '/api/payment/webhook') {
      const origin = request.headers.get('origin');
      if (origin && !isAllowedOrigin(origin, request)) {
        return NextResponse.json({ error: 'Cross-origin request blocked' }, { status: 403 });
      }
    }
  }

  const roles = isApiRoute ? requiredApiRoles(pathname, request.method) : null;
  if (roles && (!payload || !roles.includes(payload.role))) {
    return NextResponse.json(
      { error: payload ? 'Forbidden' : 'Unauthorized' },
      {
        status: payload ? 403 : 401,
      }
    );
  }

  // Attach identity headers for route handlers.
  // We explicitly delete client-provided headers to prevent header injection.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.delete('x-user-id');
  requestHeaders.delete('x-user-email');
  requestHeaders.delete('x-user-role');

  if (payload) {
    requestHeaders.set('x-user-id', payload.userId);
    requestHeaders.set('x-user-email', payload.email);
    requestHeaders.set('x-user-role', payload.role);
  }

  return NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|images/|public).*)'],
};
