import { afterEach, describe, expect, it, vi } from "vitest";

const sendMail = vi.fn();

vi.mock("nodemailer", () => ({
  default: {
    createTransport: vi.fn(() => ({ sendMail })),
  },
}));

import { MailService, mailConfigFromEnv, mailConfigured } from "./mail.js";

afterEach(() => {
  sendMail.mockReset();
});

describe("mail", () => {
  it("detects configuration from the environment", () => {
    const config = mailConfigFromEnv({
      MAIL_HOST: "smtp.example.com",
      MAIL_PORT: "465",
      MAIL_USERNAME: "bot@example.com",
      MAIL_PASSWORD: "secret",
    } as NodeJS.ProcessEnv);

    expect(config.secure).toBe(true);
    expect(mailConfigured(config)).toBe(true);
  });

  it("does not consider missing credentials configured", () => {
    expect(mailConfigured(mailConfigFromEnv({} as NodeJS.ProcessEnv))).toBe(false);
  });

  it("sends an invite with a link", async () => {
    const service = new MailService({
      host: "smtp.example.com",
      port: 465,
      secure: true,
      username: "bot@example.com",
      password: "secret",
      from: "bot@example.com",
    });

    await service.sendInvite({
      to: "new@example.com",
      workspaceName: "Acme <QA>",
      inviterEmail: "owner@example.com",
      role: "member",
      inviteUrl: "https://guides.example.com/invite/token",
    });

    expect(sendMail).toHaveBeenCalledOnce();
    const message = sendMail.mock.calls[0]![0] as { to: string; subject: string; text: string; html: string };
    expect(message.to).toBe("new@example.com");
    expect(message.subject).toContain("Acme <QA>");
    expect(message.text).toContain("https://guides.example.com/invite/token");
    expect(message.html).toContain("Acme &lt;QA&gt;");
  });
});
