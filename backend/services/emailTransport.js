const nodemailer = require("nodemailer");

function failure(status, message) {
  return { success: false, status, message };
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character]);
}

function readEnv(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function getSmtpSettings() {
  const host = readEnv("SMTP_HOST");
  const user = readEnv("SMTP_USER");
  // Local development uses SMTP_PASSWORD and SMTP_FROM.
  // Render was configured with SMTP_PASS and EMAIL_FROM.
  const password = readEnv("SMTP_PASSWORD", "SMTP_PASS");
  const from = readEnv("SMTP_FROM", "EMAIL_FROM");
  const secureRaw = String(process.env.SMTP_SECURE || "").trim().toLowerCase();
  const port = Number(String(process.env.SMTP_PORT || "").trim());
  const missing = [
    !host && "SMTP_HOST",
    !user && "SMTP_USER",
    !password && "SMTP_PASSWORD or SMTP_PASS",
    !from && "SMTP_FROM or EMAIL_FROM",
    (!Number.isInteger(port) || port < 1 || port > 65535) && "SMTP_PORT",
    !["true", "false"].includes(secureRaw) && "SMTP_SECURE",
  ].filter(Boolean);
  if (missing.length) return { missing };
  return {
    host,
    port,
    secure: secureRaw === "true",
    auth: { user, pass: password },
    from,
  };
}

function sanitizeSmtpDetail(error, password) {
  const raw = [error?.response, error?.message].filter((part) => typeof part === "string").join(" ");
  const redacted = password ? raw.split(password).join("[redacted]") : raw;
  return redacted.replace(/\s+/g, " ").slice(0, 300);
}

function logSmtpFailure(error, password) {
  console.error("[email] delivery failed", {
    code: error?.code || "SMTP_ERROR",
    responseCode: error?.responseCode || null,
    command: error?.command || null,
    response: sanitizeSmtpDetail(error, password),
  });
}

// Sends one email. SMTP passwords and message bodies are never returned.
// Sanitized provider codes are logged so a host such as Render can be diagnosed.
async function sendEmail(to, message) {
  const settings = getSmtpSettings();
  if (settings.missing) {
    console.error("[email] SMTP is not configured", { missing: settings.missing });
    return failure("NOT_CONFIGURED", "Email delivery is not configured.");
  }
  if (!to) return failure("NOT_CONFIGURED", "No email address is available.");

  const transporter = nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    // Without implicit TLS (e.g. port 587) STARTTLS is mandatory: never send
    // login details or the SMTP password over an unencrypted connection.
    requireTLS: !settings.secure,
    auth: { user: settings.auth.user, pass: settings.auth.pass },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 10000,
  });

  try {
    await transporter.verify();
    await transporter.sendMail({ from: settings.from, to, ...message });
    return { success: true, status: "SENT", message: "Email sent." };
  } catch (error) {
    logSmtpFailure(error, settings.auth.pass);
    return failure("FAILED", "Email delivery failed. Check the SMTP configuration and try again.");
  }
}

async function sendSetupEmail({ user, setupUrl }) {
  const name = escapeHtml(user?.full_name);
  const escapedUrl = escapeHtml(setupUrl);
  return sendEmail(user?.email, {
    subject: "Set up your Aarogya Drishti account",
    text: `Hello ${user?.full_name || "District Admin"},\n\nUse this secure link to set up your Aarogya Drishti account:\n${setupUrl}\n\nThis link expires in 24 hours and can only be used once.`,
    html: `<p>Hello ${name || "District Admin"},</p><p>Use the secure link below to set up your Aarogya Drishti account:</p><p><a href="${escapedUrl}">Set up your account</a></p><p>This link expires in 24 hours and can only be used once.</p>`,
  });
}

// Username, temporary password and login address for a new District Admin.
// The temporary password only exists in this email; the database keeps a bcrypt hash.
async function sendTemporaryCredentialsEmail({ user, username, temporaryPassword, loginUrl }) {
  const name = user?.full_name || "staff member";
  return sendEmail(user?.email, {
    subject: "Your Aarogya Drishti login details",
    text: [
      `Hello ${name},`,
      "",
      "A staff account has been created for you in Aarogya Drishti.",
      "",
      `Login page: ${loginUrl}`,
      `Username: ${username}`,
      `Temporary password: ${temporaryPassword}`,
      "",
      "The temporary password expires in 24 hours.",
      "When you sign in you must choose a new password. Two-step verification may be required for your role.",
      "Do not share these details with anyone.",
    ].join("\n"),
    html: `<p>Hello ${escapeHtml(name)},</p>`
      + "<p>A staff account has been created for you in Aarogya Drishti.</p>"
      + `<p>Login page: <a href="${escapeHtml(loginUrl)}">${escapeHtml(loginUrl)}</a><br>`
      + `Username: <strong>${escapeHtml(username)}</strong><br>`
      + `Temporary password: <strong>${escapeHtml(temporaryPassword)}</strong></p>`
      + "<p>The temporary password expires in 24 hours.</p>"
      + "<p>When you sign in you must choose a new password. Two-step verification may be required for your role.</p>"
      + "<p>Do not share these details with anyone.</p>",
  });
}

module.exports = { sendSetupEmail, sendTemporaryCredentialsEmail };
