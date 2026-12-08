const nodemailer = require('nodemailer');
const { config } = require('../config/config');
const { logInfo, logError } = require('../utils/logger');

class MailService {
   constructor() {
      this.transporter = null;

      if (config.smtpHost && config.smtpUser && config.smtpPass) {
         this.transporter = nodemailer.createTransport({
            host: config.smtpHost,
            port: config.smtpPort,
            secure: config.smtpSecure,
            auth: {
               user: config.smtpUser,
               pass: config.smtpPass,
            },
         });
      }
   }

   async sendRecoveryEmail(to, link) {
      if (!this.transporter) {
         logInfo('MAIL_RECOVERY_MOCK', { to, link });
         return { mocked: true };
      }

      const mailOptions = {
         from: config.smtpFrom,
         to,
         subject: 'Recuperación de contraseña - LeinsAdvisor',
         html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
               <h2 style="color: #1a1a1a;">Recuperación de contraseña</h2>
               <p>Recibimos una solicitud para restablecer tu contraseña en LeinsAdvisor.</p>
               <p>Haz clic en el siguiente botón para crear una nueva contraseña (este enlace expira en 15 minutos):</p>
               <p style="margin: 24px 0;">
                  <a href="${link}" style="background-color: #2563eb; color: #ffffff; padding: 12px 24px; text-decoration: none; border-radius: 6px; display: inline-block; font-weight: bold;">
                     Restablecer contraseña
                  </a>
               </p>
               <p style="font-size: 12px; color: #666;">Si no solicitaste este cambio, puedes ignorar este correo de forma segura.</p>
            </div>
         `,
      };

      try {
         const info = await this.transporter.sendMail(mailOptions);
         logInfo('MAIL_RECOVERY_SENT', { to, messageId: info.messageId });
         return info;
      } catch (error) {
         logError('MAIL_RECOVERY_ERROR', { to, error: error.message });
         throw error;
      }
   }
}

module.exports = MailService;
