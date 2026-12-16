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
      temporaryPassword = null,
      portalUrl = `${(config.frontendUrl || 'https://app.leinsadvisor.cl').replace(/\/$/, '')}/portal/login`,
   }) {
      if (!this.transporter) {
         logInfo('MAIL_WELCOME_MOCK', { to, username, companiesText });
         return { mocked: true };
      }

      const safeName = escapeHtml(clientName || username || 'Cliente');
      const safeCompanies = escapeHtml(companiesText || 'Tu empresa');
      const safeUser = escapeHtml(username || to);
      const safeUrl = escapeHtml(portalUrl);
      const hasTempPass = Boolean(temporaryPassword && String(temporaryPassword).trim());
      const safePass = hasTempPass ? escapeHtml(String(temporaryPassword).trim()) : null;

      const gifPath = path.resolve(__dirname, '..', 'public', 'assets', 'jeito-morph.gif');
      const hasGif = fs.existsSync(gifPath);

      const heroImageHtml = hasGif
         ? `<img src="cid:jeito-morph" width="180" height="90" alt="Jeito" style="display:block;border:0;outline:none;margin:0 auto 14px auto;" />`
         : `<div style="font-size:28px;font-weight:900;color:#FFFFFF;margin:0 auto 14px auto;">jeito</div>`;

      const passwordRowHtml = safePass
         ? `
                              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #DCE6FA;border-radius:10px;">
                                 <tr>
                                    <td style="padding:10px 14px;font-size:12.5px;font-weight:700;color:#55607A;">Clave temporal</td>
                                    <td align="right" style="padding:10px 14px;font-size:13px;font-weight:800;color:#0A1A3F;">${safePass}</td>
                                 </tr>
                              </table>`
         : `
                              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #DCE6FA;border-radius:10px;">
                                 <tr>
                                    <td style="padding:10px 14px;font-size:12.5px;font-weight:700;color:#55607A;">Contraseña</td>
                                    <td align="right" style="padding:10px 14px;font-size:12.5px;font-weight:700;color:#0A1A3F;">Tu clave asignada (o usa &ldquo;¿Olvidaste tu contraseña?&rdquo;)</td>
                                 </tr>
                              </table>`;

      const html = `<!DOCTYPE html>
<html lang="es">
<head>
   <meta charset="UTF-8" />
   <meta name="viewport" content="width=device-width, initial-scale=1.0" />
   <title>Bienvenido a Jeito</title>
   <!--[if !mso]><!-->
   <link href="https://fonts.googleapis.com/css2?family=Nunito:wght@600;700;800;900&display=swap" rel="stylesheet" />
   <!--<![endif]-->
</head>
<body style="margin:0;padding:0;background-color:#EEF4FF;font-family:'Nunito',Arial,Helvetica,sans-serif;color:#0A1A3F;">
   <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#EEF4FF;padding:32px 16px;">
      <tr>
         <td align="center">
            <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border-radius:24px;border:1px solid #DCE6FA;overflow:hidden;">
               <tr>
                  <td align="center" style="background-color:#0D2459;padding:36px 32px 32px 32px;">
                     ${heroImageHtml}
                     <p style="margin:0 0 8px 0;font-size:11px;font-weight:800;letter-spacing:1.4px;text-transform:uppercase;color:#93C5FD;">
                        BIENVENIDO A JEITO
                     </p>
                     <h1 style="margin:0;font-size:26px;line-height:1.25;font-weight:900;color:#FFFFFF;">
                        Tu gestión contable y financiera, <span style="color:#60A5FA;">más simple.</span>
                     </h1>
                  </td>
               </tr>
               <tr>
                  <td style="padding:32px 36px 28px 36px;">
                     <h2 style="margin:0 0 10px 0;font-size:22px;font-weight:900;color:#0A1A3F;">
                        ¡Hola, ${safeName}!
                     </h2>
                     <p style="margin:0 0 22px 0;font-size:14.5px;line-height:1.55;font-weight:600;color:#55607A;">
                        Ya habilitamos tu acceso al Portal de Clientes de <strong style="color:#0A1A3F;">Jeito</strong> para que revises tus facturas del SII, cartolas bancarias, conciliaciones y remuneraciones en un solo lugar.
                     </p>

                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F8FAFF;border:1px solid #E2EAFD;border-radius:16px;margin-bottom:24px;">
                        <tr>
                           <td style="padding:18px 20px;">
                              <p style="margin:0 0 12px 0;font-size:11px;font-weight:800;letter-spacing:1px;text-transform:uppercase;color:#1F6BFF;">
                                 TUS CREDENCIALES DE ACCESO
                              </p>
                              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #DCE6FA;border-radius:10px;margin-bottom:8px;">
                                 <tr>
                                    <td style="padding:10px 14px;font-size:12.5px;font-weight:700;color:#55607A;">Empresa(s)</td>
                                    <td align="right" style="padding:10px 14px;font-size:13px;font-weight:800;color:#0A1A3F;">${safeCompanies}</td>
                                 </tr>
                              </table>
                              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFFFFF;border:1px solid #DCE6FA;border-radius:10px;margin-bottom:8px;">
                                 <tr>
                                    <td style="padding:10px 14px;font-size:12.5px;font-weight:700;color:#55607A;">Usuario / Correo</td>
                                    <td align="right" style="padding:10px 14px;font-size:13px;font-weight:800;color:#0A1A3F;">${safeUser}</td>
                                 </tr>
                              </table>
                              ${passwordRowHtml}
                           </td>
                        </tr>
                     </table>

                     <p style="margin:0 0 12px 0;font-size:14px;font-weight:800;color:#0A1A3F;">
                        ¿Cómo empezar en 3 pasos?
                     </p>
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAFCFF;border:1px solid #E8EFFD;border-radius:12px;margin-bottom:8px;">
                        <tr>
                           <td style="padding:12px 14px;">
                              <strong style="color:#1F6BFF;">1. Inicia sesión:</strong>
                              <span style="font-size:13px;color:#55607A;"> Ingresa al portal con tu usuario y actualiza tu contraseña en tu perfil.</span>
                           </td>
                        </tr>
                     </table>
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAFCFF;border:1px solid #E8EFFD;border-radius:12px;margin-bottom:8px;">
                        <tr>
                           <td style="padding:12px 14px;">
                              <strong style="color:#1F6BFF;">2. Revisa tus documentos:</strong>
                              <span style="font-size:13px;color:#55607A;"> Consulta facturas de venta, compras y honorarios sincronizados con el SII.</span>
                           </td>
                        </tr>
                     </table>
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAFCFF;border:1px solid #E8EFFD;border-radius:12px;margin-bottom:24px;">
                        <tr>
                           <td style="padding:12px 14px;">
                              <strong style="color:#1F6BFF;">3. Concilia y controla:</strong>
                              <span style="font-size:13px;color:#55607A;"> Visualiza tus cartolas bancarias, pagos pendientes y estado financiero.</span>
                           </td>
                        </tr>
                     </table>

                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                           <td align="center">
                              <a
                                 href="${safeUrl}"
                                 target="_blank"
                                 style="display:block;width:100%;background-color:#1F6BFF;color:#FFFFFF;text-decoration:none;font-size:15px;font-weight:800;padding:15px 24px;border-radius:999px;text-align:center;"
                              >
                                 Ingresar al Portal de Clientes →
                              </a>
                           </td>
                        </tr>
                     </table>
                  </td>
               </tr>
               <tr>
                  <td style="background-color:#F8FAFF;border-top:1px solid #E2EAFD;padding:18px 36px;">
                     <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                        <tr>
                           <td style="font-size:16px;font-weight:900;color:#0A1A3F;">
                              jeito
                           </td>
                           <td align="right" style="font-size:12px;font-weight:700;color:#55607A;">
                              ¿Dudas con tu acceso?<br />
                              <a href="mailto:soporte@leinsadvisor.cl" style="color:#1F6BFF;text-decoration:none;font-weight:800;">soporte@leinsadvisor.cl</a>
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
         ...(hasGif
            ? {
                 attachments: [
                    {
                       filename: 'jeito-morph.gif',
                       path: gifPath,
                       cid: 'jeito-morph',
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
