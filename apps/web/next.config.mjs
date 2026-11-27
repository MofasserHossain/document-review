export default {
  transpilePackages: ['@review/core'],
  async rewrites() {
    return [
      { source: '/documents/:path*', destination: '/api/documents/:path*' },
      { source: '/values/:path*', destination: '/api/values/:path*' },
    ];
  },
};
