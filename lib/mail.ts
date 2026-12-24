/**
 * A very small SMTP sender, used only for password reset codes.
 *
 * It supports the two normal cases: implicit TLS on port 465 and a plain
 * connection with STARTTLS on 587/25. It is not a general mail library: one
 * message, one connection, no queue. Credentials come from env and are never
 * logged.
 */

import { connect as netConnect, type Socket } from "node:net";
import { connect as tlsConnect, type TLSSocket } from "node:tls";

export interface SmtpSettings {
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
}

/** SMTP settings from env, or null when mail is not configured. */
export function smtpSettings(): SmtpSettings | null {
  const host = process.env.SMTP_HOST?.trim();
  const portRaw = process.env.SMTP_PORT?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS;
  const from = process.env.MAIL_FROM?.trim();
  if (!host || !portRaw || !user || !pass || !from) return null;
  const port = Number(portRaw);
  if (!Number.isInteger(port) || port <= 0) return null;
  return { host, port, user, pass, from };
}

type Line = { code: number; text: string };

/** Reads SMTP replies, which may span several lines, until the final one. */
class ReplyReader {
  private buffer = "";
  private pending: ((line: Line) => void) | null = null;

  constructor(socket: Socket | TLSSocket) {
    socket.on("data", (chunk: Buffer) => {
      this.buffer += chunk.toString("utf8");
      this.pump();
    });
  }

  private take(): Line | null {
    const lines = this.buffer.split("\r\n");
    if (lines.length < 2) return null;
    let text: string[] = [];
    let consumed = 0;
    for (const line of lines.slice(0, -1)) {
      consumed += line.length + 2;
      const match = /^(\d{3})([ -])(.*)$/.exec(line);
      if (!match) continue;
      text.push(match[3]);
      if (match[2] === " ") {
        this.buffer = this.buffer.slice(consumed);
        return { code: Number(match[1]), text: text.join(" ") };
      }
    }
    return null;
  }

  private pump() {
    while (this.pending) {
      const line = this.take();
      if (!line) return;
      const resolve = this.pending;
      this.pending = null;
      resolve(line);
    }
  }

  next(): Promise<Line> {
    return new Promise((resolve) => {
      this.pending = resolve;
      this.pump();
    });
  }
}

function connectSocket(settings: SmtpSettings): Promise<Socket | TLSSocket> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => reject(error);
    const socket =
      settings.port === 465
        ? tlsConnect({ host: settings.host, port: settings.port, servername: settings.host })
        : netConnect({ host: settings.host, port: settings.port });
    socket.once("error", onError);
    socket.once("connect", () => {
      socket.removeListener("error", onError);
      resolve(socket);
    });
  });
}

function upgrade(socket: Socket): Promise<TLSSocket> {
  return new Promise((resolve, reject) => {
    const secure = tlsConnect({ socket, servername: "localhost" });
    secure.once("secureConnect", () => resolve(secure));
    secure.once("error", reject);
  });
}

function write(socket: Socket | TLSSocket, text: string) {
  socket.write(`${text}\r\n`);
}

function base64(value: string) {
  return Buffer.from(value, "utf8").toString("base64");
}

/** Sends one plain-text message. Throws when the server refuses any step. */
export async function sendMail(
  settings: SmtpSettings,
  to: string,
  subject: string,
  body: string,
): Promise<void> {
  let socket = await connectSocket(settings);
  let reader = new ReplyReader(socket);

  const expect = async (allowed: number[]): Promise<Line> => {
    const reply = await reader.next();
    if (!allowed.includes(reply.code)) {
      throw new Error(`SMTP refused the message (${reply.code}).`);
    }
    return reply;
  };

  await expect([220]);
  write(socket, "EHLO hisaab");
  const ehlo = await expect([250]);

  if (settings.port !== 465) {
    if (!/STARTTLS/i.test(ehlo.text)) throw new Error("SMTP server has no STARTTLS.");
    write(socket, "STARTTLS");
    await expect([220]);
    socket = await upgrade(socket);
    reader = new ReplyReader(socket);
    write(socket, "EHLO hisaab");
    await expect([250]);
  }

  write(socket, "AUTH LOGIN");
  await expect([334]);
  write(socket, base64(settings.user));
  await expect([334]);
  write(socket, base64(settings.pass));
  await expect([235]);

  write(socket, `MAIL FROM:<${settings.from}>`);
  await expect([250]);
  write(socket, `RCPT TO:<${to}>`);
  await expect([250, 251]);
  write(socket, "DATA");
  await expect([354]);

  const clean = body.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n").replace(/^\./gm, "..");
  socket.write(`From: ${settings.from}\r\nTo: ${to}\r\nSubject: ${subject}\r\n\r\n`);
  socket.write(`${clean}\r\n.\r\n`);
  await expect([250]);

  write(socket, "QUIT");
  socket.end();
}
