require('dotenv').config();

const config = {
   env: process.env.NODE_ENV || 'dev',
   port: process.env.PORT || 3000,
   dbUser: process.env.DB_USER,
   dbPassword: process.env.DB_PASSWORD,
   dbHost: process.env.DB_HOST,
   dbName: process.env.DB_NAME,
   dbPort: process.env.DB_PORT,
   jwtAccessSecret: process.env.JWT_ACCESS_SECRET || 'access-secret-dev',
   jwtRefreshSecret: process.env.JWT_REFRESH_SECRET || 'refresh-secret-dev',
   jwtAccessExpires: process.env.JWT_ACCESS_EXPIRES || '30s',
   jwtRefreshExpires: process.env.JWT_REFRESH_EXPIRES || '30d',
   tz: process.env.TZ || 'America/Santiago',
   maxActiveSessions: parseInt(process.env.MAX_ACTIVE_SESSIONS || '5', 10),
   mysqlAesKey: process.env.MYSQL_AES_KEY || 'dev_only_key_cambia_esto',
   siiSyncStaleMinutes: parseInt(process.env.SII_SYNC_STALE_MINUTES || '120', 10),
   allowUnscopedSuperAdminEntityAccess:
      String(process.env.ALLOW_UNSCOPED_SUPERADMIN_ENTITY_ACCESS || 'false').toLowerCase() === 'true',
   emissoApiUrl: process.env.EMISSO_API_URL || 'https://connect.emisso.ai/api/v1',
   emissoApiKey: process.env.EMISSO_API_KEY || '',
   emissoWebhookSecret: process.env.EMISSO_WEBHOOK_SECRET || process.env.EMISSO_WEBHOOK_URL || '',
   emissoWebhookToleranceSeconds: parseInt(process.env.EMISSO_WEBHOOK_TOLERANCE_SECONDS || '300', 10),
   smtpHost: process.env.SMTP_HOST || '',
   smtpPort: parseInt(process.env.SMTP_PORT || '465', 10),
   smtpSecure: String(process.env.SMTP_SECURE || 'true').toLowerCase() === 'true',
   smtpUser: process.env.SMTP_USER || '',
   smtpPass: process.env.SMTP_PASS || '',
   smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || '',
   frontendUrl: process.env.FRONTEND_URL || 'https://app.leinsadvisor.cl',
};

module.exports = {
   config
};
