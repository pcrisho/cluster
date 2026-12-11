import { ConfigService } from "@nestjs/config";
import * as nodemailer from "nodemailer";
import { MailService } from "./mail.service";

jest.mock("nodemailer", () => ({ createTransport: jest.fn() }));

describe("MailService", () => {
  const sendMail = jest.fn().mockResolvedValue({});
  const message = { subject: "Hi", html: "<p>Hi</p>", text: "Hi" };
  let mail: MailService;

  beforeEach(() => {
    sendMail.mockClear();
    (nodemailer.createTransport as jest.Mock).mockReturnValue({ sendMail });
    mail = new MailService(new ConfigService({ SMTP_HOST: "localhost" }));
  });

  it("never sends to a .invalid address, and does not throw", async () => {
    await expect(
      mail.send({ ...message, to: "ext-1@external.invalid" }),
    ).resolves.toBeUndefined();
    await mail.send({ ...message, to: "EXT-2@External.Invalid" });
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("sends to a real address", async () => {
    await mail.send({ ...message, to: "ana@mail.com" });
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ to: "ana@mail.com" }),
    );
  });
});
