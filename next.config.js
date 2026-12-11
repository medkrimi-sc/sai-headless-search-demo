/** @type {import('next').NextConfig} */
const nextConfig = {
  trailingSlash: true,
  outputFileTracingIncludes: {
    '/**': ['./data/products.json.gz'],
  },
};

module.exports = nextConfig;
