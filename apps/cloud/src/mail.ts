import nodemailer, { type Transporter } from "nodemailer";

export interface MailConfig {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  from?: string;
  secure?: boolean;
}

export function mailConfigFromEnv(env = process.env): MailConfig {
  const port = Number(env.MAIL_PORT ?? 587);
  return {
    host: env.MAIL_HOST,
    port,
    username: env.MAIL_USERNAME,
    password: env.MAIL_PASSWORD,
    from: env.MAIL_FROM ?? env.MAIL_USERNAME,
    secure: env.MAIL_SECURE ? env.MAIL_SECURE === "true" : port === 465,
  };
}

export function mailConfigured(config: MailConfig): boolean {
  return Boolean(config.host && config.username && config.password && config.from);
}

export interface InviteEmail {
  to: string;
  workspaceName: string;
  inviterEmail: string;
  role: string;
  inviteUrl: string;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

export class MailService {
  private transporter: Transporter | null = null;

  constructor(private readonly config: MailConfig = mailConfigFromEnv()) {}

  get configured(): boolean {
    return mailConfigured(this.config);
  }

  async verify(): Promise<boolean> {
    if (!this.configured) return false;
    await this.getTransporter().verify();
    return true;
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        auth: {
          user: this.config.username,
          pass: this.config.password,
        },
      });
    }
    return this.transporter;
  }

  async sendInvite(email: InviteEmail): Promise<boolean> {
    if (!this.configured) {
      console.log(`[mail] invite for ${email.to}: ${email.inviteUrl}`);
      return false;
    }

    const workspace = escapeHtml(email.workspaceName);
    const inviter = escapeHtml(email.inviterEmail);
    const url = escapeHtml(email.inviteUrl);
    await this.getTransporter().sendMail({
      from: this.config.from,
      to: email.to,
      subject: `You're invited to ${email.workspaceName} on 4lothru`,
      text: [
        `${email.inviterEmail} invited you to the ${email.workspaceName} workspace on 4lothru as ${email.role}.`,
        "",
        `Accept the invite: ${email.inviteUrl}`,
        "",
        "The link expires in 7 days.",
      ].join("\n"),
      html: `
        <p><strong>${inviter}</strong> invited you to the <strong>${workspace}</strong> workspace on 4lothru as ${escapeHtml(
          email.role,
        )}.</p>
        <p><a href="${url}">Accept the invite</a></p>
        <p>The link expires in 7 days.</p>
      `,
    });
    return true;
  }
}
