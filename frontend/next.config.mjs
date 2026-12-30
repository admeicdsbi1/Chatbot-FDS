/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // The chat lived at / until 2026-12-22: old links (the 3D viewer's "Ask about this part", a case's
  // "Ask about this", bookmarks) carry ?ask= or ?case= and go on to it, with all their parameters.
  async redirects() {
    return ["ask", "case"].map((key) => ({ source: "/", has: [{ type: "query", key }], destination: "/ask", permanent: false }));
  },
  async headers() {
    return [
      {   // the version is in the name, so a browser keeps it for good
        source: "/viewer/lib/:file*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
};

export default nextConfig;
