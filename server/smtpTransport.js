const net = require("net");
const tls = require("tls");
const crypto = require("crypto");

function clean(value) {
  return String(value == null ? "" : value).trim();
}

function normalizeEmail(value) {
  return clean(value).toLowerCase();
}

function privateHostOrIp(hostname) {
  const host = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (["localhost", "localhost.localdomain"].includes(host)) return true;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const parts = host.split(".").map(Number);
    return parts[0] === 10 || parts[0] === 127 || parts[0] === 0 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168) || (parts[0] === 169 && parts[1] === 254);
  }
  if (!host.includes(":")) return false;
  return host === "::1" || host === "::" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:");
}

function smtpConfig(env = process.env) {
  const host = clean(env.MP_OUTREACH_SMTP_HOST).toLowerCase();
  const port = Math.max(1, Math.min(65535, Number(env.MP_OUTREACH_SMTP_PORT) || (env.MP_OUTREACH_SMTP_SECURE === "1" ? 465 : 587)));
  const secure = env.MP_OUTREACH_SMTP_SECURE === "1";
  const starttls = env.MP_OUTREACH_SMTP_STARTTLS !== "0";
  const username = clean(env.MP_OUTREACH_SMTP_USERNAME);
  const passwordConfigured = Boolean(clean(env.MP_OUTREACH_SMTP_PASSWORD));
  const timeoutMs = Math.max(1000, Math.min(15000, Number(env.MP_OUTREACH_SMTP_TIMEOUT_MS) || 5000));
  const senderEmail = normalizeEmail(env.MP_OUTREACH_SENDER_EMAIL);
  const senderName = clean(env.MP_OUTREACH_SENDER_NAME);
  const enabled = clean(env.MP_OUTREACH_TRANSPORT).toLowerCase() === "smtp" || Boolean(host);
  const configured = enabled && Boolean(host && port && senderEmail && senderName && (!username || passwordConfigured));
  const hashInput = { host, port, secure, starttls, username, senderEmail, senderName };
  return {
    enabled,
    configured,
    host,
    port,
    secure,
    starttls,
    username,
    passwordConfigured,
    password: clean(env.MP_OUTREACH_SMTP_PASSWORD),
    timeoutMs,
    senderEmail,
    senderName,
    loopbackOrPrivate: privateHostOrIp(host),
    allowPlaintext: env.MP_OUTREACH_SMTP_ALLOW_PLAINTEXT === "1",
    configHash: crypto.createHash("sha256").update(JSON.stringify(hashInput)).digest("hex"),
  };
}

function encodeAddress(name, email) {
  const cleanName = clean(name).replace(/[\r\n"]/g, "");
  return cleanName ? `"${cleanName}" <${normalizeEmail(email)}>` : normalizeEmail(email);
}

function dotStuff(value) {
  return String(value || "").replace(/\r?\n/g, "\r\n").split("\r\n").map((line) => line.startsWith(".") ? `.${line}` : line).join("\r\n");
}

function base64(value) {
  return Buffer.from(String(value), "utf8").toString("base64");
}

class SmtpSession {
  constructor(config) {
    this.config = config;
    this.socket = null;
    this.buffer = "";
    this.lineBuffer = [];
    this.queue = [];
    this.timer = null;
    this.authMechanisms = new Set();
  }

  async connect() {
    const { host, port, secure, timeoutMs } = this.config;
    this.socket = secure
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: process.env.MP_OUTREACH_SMTP_ALLOW_INVALID_TLS === "1" ? false : true })
      : net.connect({ host, port });
    this.socket.setEncoding("utf8");
    this.socket.on("data", (chunk) => this.acceptData(chunk));
    await this.waitForConnect();
    await this.readReply(220);
  }

  waitForConnect() {
    return new Promise((resolve, reject) => {
      const sock = this.socket;
      const onError = (error) => cleanup(() => reject(error));
      const onReady = () => cleanup(resolve);
      const cleanup = (done) => {
        sock.off("error", onError);
        sock.off("connect", onReady);
        sock.off("secureConnect", onReady);
        done();
      };
      sock.once("error", onError);
      sock.once("connect", onReady);
      sock.once("secureConnect", onReady);
      setTimeout(() => onError(new Error("SMTP connection timed out")), this.config.timeoutMs).unref?.();
    });
  }

  acceptData(chunk) {
    this.buffer += chunk;
    let index;
    while ((index = this.buffer.indexOf("\n")) >= 0) {
      this.lineBuffer.push(this.buffer.slice(0, index + 1));
      this.buffer = this.buffer.slice(index + 1);
    }
    this.drainLines();
  }

  drainLines() {
    const pending = this.queue[0];
    if (!pending) return;
    while (this.lineBuffer.length) pending.lines.push(this.lineBuffer.shift());
    if (pending.lines.length) {
      const last = pending.lines[pending.lines.length - 1];
      if (/^\d{3} /.test(last)) {
        this.queue.shift();
        clearTimeout(pending.timer);
        pending.resolve(pending.lines);
      }
    }
  }

  readReply(expected) {
    return new Promise((resolve, reject) => {
      const pending = {
        lines: [],
        timer: setTimeout(() => {
          this.queue = this.queue.filter((item) => item !== pending);
          reject(new Error(`SMTP reply timed out waiting for ${expected}`));
        }, this.config.timeoutMs),
        resolve: (lines) => {
          const code = Number(String(lines[lines.length - 1] || "").slice(0, 3));
          const text = lines.join("").trim();
          if (expected && code !== expected) reject(new Error(`SMTP expected ${expected}, received ${code || "no code"}: ${text.slice(0, 160)}`));
          else resolve({ code, text, lines });
        },
      };
      pending.timer.unref?.();
      this.queue.push(pending);
      this.drainLines();
    });
  }

  async command(command, expected) {
    this.socket.write(`${command}\r\n`);
    return this.readReply(expected);
  }

  async upgradeToTls() {
    await this.command("STARTTLS", 220);
    const plain = this.socket;
    this.socket = tls.connect({ socket: plain, servername: this.config.host, rejectUnauthorized: process.env.MP_OUTREACH_SMTP_ALLOW_INVALID_TLS === "1" ? false : true });
    this.socket.setEncoding("utf8");
    this.buffer = "";
    this.socket.on("data", (chunk) => this.acceptData(chunk));
    await new Promise((resolve, reject) => {
      this.socket.once("secureConnect", resolve);
      this.socket.once("error", reject);
      setTimeout(() => reject(new Error("SMTP STARTTLS upgrade timed out")), this.config.timeoutMs).unref?.();
    });
  }

  async authenticate() {
    if (!this.config.username) return;
    if (this.authMechanisms.has("PLAIN")) {
      const payload = Buffer.concat([Buffer.from([0]), Buffer.from(this.config.username, "utf8"), Buffer.from([0]), Buffer.from(this.config.password, "utf8")]).toString("base64");
      await this.command(`AUTH PLAIN ${payload}`, 235);
      return;
    }
    if (!this.authMechanisms.has("LOGIN")) throw new Error("SMTP server does not advertise AUTH PLAIN or LOGIN");
    await this.command("AUTH LOGIN", 334);
    await this.command(base64(this.config.username), 334);
    await this.command(base64(this.config.password), 235);
  }

  async prepare() {
    await this.connect();
    let ehlo = await this.command(`EHLO smartwebadvisors.local`, 250);
    const supportsStarttls = ehlo.lines.some((line) => /^250[ -]STARTTLS(?:\s|$)/i.test(line));
    let tlsActive = this.config.secure;
    if (!this.config.secure && this.config.starttls && supportsStarttls) {
      await this.upgradeToTls();
      tlsActive = true;
      ehlo = await this.command(`EHLO smartwebadvisors.local`, 250);
    }
    ehlo.lines.filter((line) => /^250[ -]AUTH(?:\s|=)/i.test(line)).forEach((line) => {
      line.replace(/^250[ -]AUTH(?:\s|=)?/i, "").split(/\s+/).map((item) => item.trim().toUpperCase()).filter(Boolean).forEach((item) => this.authMechanisms.add(item));
    });
    if (!tlsActive && !this.config.loopbackOrPrivate && !this.config.allowPlaintext) {
      throw new Error("SMTP transport refused plaintext external delivery; enable STARTTLS/TLS or use an isolated private test sink");
    }
    if (!tlsActive && this.config.username && !this.config.loopbackOrPrivate && !this.config.allowPlaintext) {
      throw new Error("SMTP authentication requires TLS outside loopback/private test sinks");
    }
    await this.authenticate();
  }

  async verifySender() {
    const result = await this.command(`MAIL FROM:<${normalizeEmail(this.config.senderEmail)}>`, 250);
    await this.command("RSET", 250).catch(() => {});
    return { accepted: true, response: result.text.replace(/\s+/g, " ").slice(0, 160) };
  }

  async send(message) {
    await this.verifySender();
    await this.command(`RCPT TO:<${normalizeEmail(message.recipient)}>`, 250);
    await this.command("DATA", 354);
    const messageId = `<${crypto.createHash("sha256").update(`${message.idempotencyKey}:${message.recipient}`).digest("hex").slice(0, 32)}@smartwebadvisors.local>`;
    const headers = [
      `Message-ID: ${messageId}`,
      `Date: ${new Date().toUTCString()}`,
      `From: ${encodeAddress(this.config.senderName, this.config.senderEmail)}`,
      `To: <${normalizeEmail(message.recipient)}>`,
      `Subject: ${clean(message.subject).replace(/[\r\n]+/g, " ")}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: 8bit",
    ];
    const data = `${headers.join("\r\n")}\r\n\r\n${dotStuff(message.body)}\r\n.\r\n`;
    this.socket.write(data);
    const result = await this.readReply(250);
    return { providerMessageId: messageId, response: result.text.replace(/\s+/g, " ").slice(0, 160) };
  }

  async close() {
    if (!this.socket) return;
    try { await this.command("QUIT", 221); } catch {}
    try { this.socket.end(); } catch {}
  }
}

async function withSmtpSession(config, operation) {
  const session = new SmtpSession(config);
  try {
    await session.prepare();
    return await operation(session);
  } finally {
    await session.close();
  }
}

async function verifySmtpTransport(config) {
  return withSmtpSession(config, async (session) => {
    const verification = await session.verifySender();
    return { ok: true, senderAccepted: true, response: verification.response, loopbackOrPrivate: config.loopbackOrPrivate, configHash: config.configHash };
  });
}

async function sendSmtpMessage(config, message) {
  return withSmtpSession(config, async (session) => {
    const sent = await session.send(message);
    return { ok: true, providerMessageId: sent.providerMessageId, response: sent.response, loopbackOrPrivate: config.loopbackOrPrivate };
  });
}

module.exports = {
  smtpConfig,
  privateHostOrIp,
  verifySmtpTransport,
  sendSmtpMessage,
};
