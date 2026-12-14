// Only a server-controlled, canonical HTTPS origin can receive cookies.
const origin = process.env.DEVMIND_BACKEND_ORIGIN
if (origin) {
  const url = new URL(origin)
  if (url.protocol !== 'https:' || url.origin !== origin || !url.hostname.includes('.') ||
      /(^|\.)localhost$|\.local$|^[\d.]+$/.test(url.hostname)) {
    throw Error('DEVMIND_BACKEND_ORIGIN must be a public HTTPS origin without a trailing slash')
  }
}

export const config = {
  framework: 'vite',
  buildCommand: 'npm run build:vercel',
  outputDirectory: 'dist',
  redirects: [{ source: '/favicon.ico', destination: '/favicon.svg', permanent: true }],
  rewrites: [
    ...(origin ? [{ source: '/api/:path*', destination: origin + '/api/:path*' }] : []),
    { source: '/((?!api(?:/|$)|assets/).*)', destination: '/index.html' },
  ],
  headers: [
    { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }] },
    { source: '/(.*)', headers: [
      { key: 'Content-Security-Policy', value: "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://avatars.githubusercontent.com; font-src 'self' data:; worker-src 'self' blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'" },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ] },
  ],
}
