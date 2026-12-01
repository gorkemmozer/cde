import nodemailer from 'nodemailer';
import type { WorkerConfig } from '../config.js';
import type { MailSender } from './process.js';

export function createSmtpSender(config: WorkerConfig): MailSender {
  const transport = nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SSL,
    requireTLS: config.SMTP_STARTTLS,
    ignoreTLS: !config.SMTP_STARTTLS && !config.SMTP_SSL,
    ...(config.SMTP_USER ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } } : {}),
  });
  return {
    async send(mail) {
      await transport.sendMail({ from: config.SMTP_FROM, ...mail });
    },
  };
}
