/** @type {import('next').NextConfig} */
const nextConfig = {
  trailingSlash: true,
  experimental: {
    outputFileTracingIncludes: {
      '/**': ['./data/products.json.gz'],
    },
  },
};

module.exports = nextConfig;
