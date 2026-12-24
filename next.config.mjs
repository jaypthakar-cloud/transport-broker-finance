const nextConfig = {
  // Server-side code talks to Postgres directly (see lib/db/connection.ts), so no
  // bundler-level secret exposure is needed. Leaflet is used client-side only.
  experimental: {},
  serverExternalPackages: ["pg", "@electric-sql/pglite", "pdfkit"],
  outputFileTracingIncludes: {
    "/finance/summary/export": ["./lib/finance/fonts/**/*"],
  },
  async redirects() {
    return ["/overview", "/fuel", "/refuelling"].map((source) => ({
      source,
      destination: "/finance",
      permanent: false,
    }));
  },
};

export default nextConfig;
