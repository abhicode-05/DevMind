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
  buildCommand: origin ? 'npm run build' : 'npm run build -- --mode showcase',
  outputDirectory: 'dist',
  rewrites: [
    ...(origin ? [{ source: '/api/:path*', destination: origin + '/api/:path*' }] : []),
    { source: '/((?!api(?:/|$)|assets/).*)', destination: '/index.html' },
  ],
  headers: [
    { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }] },
    { source: '/(.*)', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Referrer-Policy', value: 'no-referrer' },
      { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
    ] },
  ],
}
