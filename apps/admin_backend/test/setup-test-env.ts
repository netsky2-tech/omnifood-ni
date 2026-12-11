process.env.NODE_ENV ??= 'test';
process.env.DB_HOST ??= '127.0.0.1';
process.env.DB_PORT ??= '5432';
process.env.DB_USERNAME ??= 'postgres';
process.env.DB_PASSWORD ??= 'postgres';
process.env.DB_DATABASE ??= 'omnifood';
process.env.JWT_SECRET ??=
  'test-only-jwt-secret-with-at-least-thirty-two-bytes';
process.env.JWT_ISSUER ??= 'omnifood-admin';
process.env.JWT_AUDIENCE ??= 'omnifood-pos';
process.env.JWT_ACCESS_TTL_SECONDS ??= '3600';
process.env.JWT_REFRESH_TTL_SECONDS ??= '604800';
process.env.JWT_CLOCK_TOLERANCE_SECONDS ??= '5';
process.env.JWT_ALGORITHM ??= 'HS256';
process.env.HUMAN_AUTHORIZATION_RECOVERY_PEPPER ??=
  'test-only-recovery-pepper-with-at-least-thirty-two-bytes';
process.env.OMNIFOOD_BACKEND_BUILD ??= 'backend-build-1';
process.env.LICENSE_SIGNING_KEY_ID ??= 'test-v1';
process.env.LICENSE_SIGNING_PRIVATE_KEY_PEM ??=
  '-----BEGIN PRIVATE KEY-----\\nMC4CAQAwBQYDK2VwBCIEIKDeNH4A3XUyxpY08YZHCxzsi1rxLHF7ua05OOnPkxq8\\n-----END PRIVATE KEY-----\\n';
process.env.LICENSE_DEFAULT_GRACE_DAYS ??= '15';
process.env.LICENSE_WARNING_DAYS ??= '5';
