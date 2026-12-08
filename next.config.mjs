const nextConfig = {
  // Server-side code talks to Postgres directly (see lib/db/connection.ts), so no
  // bundler-level secret exposure is needed. Leaflet is used client-side only.
  experimental: {},
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
};

export default nextConfig;
