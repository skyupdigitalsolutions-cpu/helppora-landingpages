// Sends emails (password reset links) through your SMTP provider. Not configured = no emails are sent.
import nodemailer from 'nodemailer';

export function createMailer(cfg, log) {
  const s = cfg.smtp;
  const configured = Boolean(s.host && s.from);
  const transport = configured
    ? nodemailer.createTransport({ host: s.host, port: s.port, secure: s.secure, auth: s.user ? { user: s.user, pass: s.pass } : undefined, connectionTimeout: 10000 })
    : null;
  return {
    configured,
    async send({ to, subject, text }) {
      if (!transport) throw new Error('Email is not configured');
      await transport.sendMail({ from: s.from, to, subject, text });
      log?.info('email sent', { subject });
    },
  };
}
