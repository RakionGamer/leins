const fs = require('fs');
const path = require('path');
const nodemailer = require('nodemailer');
const { config } = require('../config/config');
const { logInfo, logError } = require('../utils/logger');

function escapeHtml(str) {
   return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
}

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
         subject: 'Recuperación de contraseña - Jeito',
         html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; color: #333;">
               <h2 style="color: #1a1a1a;">Recuperación de contraseña</h2>
               <p>Recibimos una solicitud para restablecer tu contraseña en Jeito.</p>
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

   async sendClientWelcomeEmail({
      to,
      clientName,
      companiesText,
      username,
      temporaryPassword,
      portalUrl = 'https://jeito.cl/login',
   }) {
      if (!this.transporter) {
         logInfo('MAIL_WELCOME_MOCK', { to, username, companiesText });
         return { mocked: true };
      }

      const safeName = escapeHtml(clientName || username || 'Cliente');
      const safeCompanies = escapeHtml(companiesText || 'Tu empresa');
      const safeUser = escapeHtml(username || to);
      const safeUrl = escapeHtml(portalUrl);
      const safePass = escapeHtml(String(temporaryPassword || '').trim());

      const logoPath = path.resolve(__dirname, '..', 'public', 'assets', 'jeito-logo.png');
      const hasLogo = fs.existsSync(logoPath);

      const heroImageHtml = hasLogo
         ? `<img src="cid:jeito-logo" width="160" height="70" alt="Jeito" style="display:block;border:0;outline:none;margin:0 auto;" />`
         : `<div style="font-size:32px;font-weight:700;color:#0A1A3F;margin:0 auto;letter-spacing:-0.5px;">jeito</div>`;

      const html = `<!DOCTYPE html>
<html lang="es">
<head>
   <meta charset="UTF-8" />
   <meta name="viewport" content="width=device-width, initial-scale=1.0" />
   <title>Bienvenido a Jeito</title>
   <!--[if !mso]><!-->
   <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
   <style type="text/css">
      @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap');
   </style>
   <!--<![endif]-->
</head>
<body style="margin:0;padding:0;background-color:#F4F7FC;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0A1A3F;-webkit-font-smoothing:antialiased;">
   <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F4F7FC;padding:40px 16px;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
      <tr>
         <td align="center" style="font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
            <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:16px;border:1px solid #E2EAFD;overflow:hidden;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">

               <!-- HEADER LIMPIO BLANCO CON LOGO JEITO -->
               <tr>
                  <td align="center" style="background-color:#FFFFFF;padding:36px 40px 24px 40px;border-bottom:1px solid #EEF3FF;">
                     ${heroImageHtml}
                     <p style="margin:14px 0 6px 0;font-size:11px;font-weight:600;letter-spacing:1.4px;text-transform:uppercase;color:#1F6BFF;">
                        PORTAL DE CLIENTES
                     </p>
                     <h1 style="margin:0;font-size:23px;line-height:1.3;font-weight:700;color:#0A1A3F;letter-spacing:-0.3px;">
                        Tu gestión contable y financiera, en un solo lugar.
                     </h1>
                  </td>
               </tr>

               <!-- CUERPO CORPORATIVO -->
               <tr>
                  <td style="padding:32px 40px 28px 40px;">
                     <p style="margin:0 0 12px 0;font-size:17px;font-weight:600;color:#0A1A3F;">
                        Hola, ${safeName}:
                     </p>
                     <p style="margin:0 0 24px 0;font-size:14.5px;line-height:1.65;font-weight:400;color:#475569;">
                        Tu cuenta en <strong style="color:#0A1A3F;font-weight:600;">Jeito</strong> ya está habilitada. Desde el portal podrás consultar tus documentos del SII, cartolas bancarias, conciliaciones y remuneraciones en tiempo real.
                     </p>

                     <!-- CREDENCIALES -->
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F8FAFF;border:1px solid #DCE6FA;border-radius:12px;margin-bottom:26px;">
                        <tr>
                           <td style="padding:20px 22px;">
                              <p style="margin:0 0 12px 0;font-size:11px;font-weight:600;letter-spacing:1.1px;text-transform:uppercase;color:#1F6BFF;">
                                 CREDENCIALES DE ACCESO
                              </p>
                              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">
                                 <tr>
                                    <td style="padding:10px 0;border-bottom:1px solid #E6EEFC;font-size:13px;font-weight:400;color:#64748B;width:36%;">Empresa(s)</td>
                                    <td align="right" style="padding:10px 0;border-bottom:1px solid #E6EEFC;font-size:13.5px;font-weight:600;color:#0A1A3F;">${safeCompanies}</td>
                                 </tr>
                                 <tr>
                                    <td style="padding:10px 0;border-bottom:1px solid #E6EEFC;font-size:13px;font-weight:400;color:#64748B;">Usuario / Correo</td>
                                    <td align="right" style="padding:10px 0;border-bottom:1px solid #E6EEFC;font-size:13.5px;font-weight:600;color:#0A1A3F;">${safeUser}</td>
                                 </tr>
                                 <tr>
                                    <td style="padding:10px 0 2px 0;font-size:13px;font-weight:400;color:#64748B;">Contraseña</td>
                                    <td align="right" style="padding:10px 0 2px 0;">
                                       <span style="display:inline-block;background-color:#EEF4FF;color:#1F6BFF;font-size:13.5px;font-weight:600;padding:4px 10px;border-radius:6px;letter-spacing:0.3px;">${safePass}</span>
                                    </td>
                                 </tr>
                              </table>
                           </td>
                        </tr>
                     </table>

                     <!-- PRIMEROS PASOS -->
                     <p style="margin:0 0 12px 0;font-size:12px;font-weight:600;text-transform:uppercase;letter-spacing:0.8px;color:#0A1A3F;">
                        Primeros pasos
                     </p>
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:28px;">
                        <tr>
                           <td style="padding:7px 0;font-size:13.5px;line-height:1.55;font-weight:400;color:#475569;">
                              <strong style="color:#1F6BFF;font-weight:600;">1.</strong> <strong style="color:#0A1A3F;font-weight:600;">Inicia sesión:</strong> Ingresa con tus credenciales y actualiza tu contraseña desde tu perfil.
                           </td>
                        </tr>
                        <tr>
                           <td style="padding:7px 0;font-size:13.5px;line-height:1.55;font-weight:400;color:#475569;">
                              <strong style="color:#1F6BFF;font-weight:600;">2.</strong> <strong style="color:#0A1A3F;font-weight:600;">Revisa tus documentos:</strong> Accede a tus facturas de venta, compras y honorarios sincronizados con el SII.
                           </td>
                        </tr>
                        <tr>
                           <td style="padding:7px 0;font-size:13.5px;line-height:1.55;font-weight:400;color:#475569;">
                              <strong style="color:#1F6BFF;font-weight:600;">3.</strong> <strong style="color:#0A1A3F;font-weight:600;">Controla tu flujo:</strong> Visualiza cartolas bancarias, pagos pendientes y reportes financieros.
                           </td>
                        </tr>
                     </table>

                     <!-- BOTÓN CTA -->
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                           <td align="center">
                              <a
                                 href="${safeUrl}"
                                 target="_blank"
                                 style="display:inline-block;background-color:#1F6BFF;color:#FFFFFF;text-decoration:none;font-size:14.5px;font-weight:600;padding:13px 34px;border-radius:10px;letter-spacing:0.2px;"
                              >
                                 Ingresar al Portal
                              </a>
                           </td>
                        </tr>
                     </table>
                  </td>
               </tr>

               <!-- FOOTER -->
               <tr>
                  <td style="background-color:#F8FAFF;border-top:1px solid #EEF3FF;padding:20px 40px;">
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                           <td style="font-size:13px;font-weight:700;color:#0A1A3F;">
                              jeito.cl
                           </td>
                           <td align="right" style="font-size:12px;font-weight:400;color:#64748B;">
                              Soporte: <a href="mailto:soporte@leinsadvisor.cl" style="color:#1F6BFF;text-decoration:none;font-weight:600;">soporte@leinsadvisor.cl</a>
                           </td>
                        </tr>
                     </table>
                  </td>
               </tr>

            </table>
         </td>
      </tr>
   </table>
</body>
</html>`;

      const mailOptions = {
         from: config.smtpFrom,
         to,
         subject: '¡Bienvenido a Jeito! Acceso a tu Portal de Clientes',
         html,
         ...(hasLogo
            ? {
                 attachments: [
                    {
                       filename: 'jeito-logo.png',
                       path: logoPath,
                       cid: 'jeito-logo',
                    },
                 ],
              }
            : {}),
      };

      try {
         const info = await this.transporter.sendMail(mailOptions);
         logInfo('MAIL_WELCOME_SENT', { to, messageId: info.messageId });
         return info;
      } catch (error) {
         logError('MAIL_WELCOME_ERROR', { to, error: error.message });
         throw error;
      }
   }
}

module.exports = MailService;
