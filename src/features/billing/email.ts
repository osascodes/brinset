function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&" + "amp;")
    .replace(/</g, "&" + "lt;")
    .replace(/>/g, "&" + "gt;")
    .replace(/"/g, "&" + "quot;");
}

export async function sendBillingEmail(input: { to: string; subject: string; title: string; body: string; shopName: string }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!key || !from || !input.to) return { sent: false };

  const html = `
    <div style="margin:0;padding:24px;background:#f4f4f5;font-family:Arial,sans-serif;color:#18181b;">
      <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;padding:28px;">
        <p style="margin:0 0 18px;font-size:18px;font-weight:700;color:#635BFF;">Brinset</p>
        <h1 style="margin:0 0 12px;font-size:22px;line-height:1.3;">${escapeHtml(input.title)}</h1>
        <p style="margin:0 0 12px;font-size:15px;line-height:1.6;">${escapeHtml(input.shopName)}</p>
        <p style="margin:0;font-size:15px;line-height:1.6;">${escapeHtml(input.body)}</p>
      </div>
    </div>
  `;

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: input.to, subject: input.subject, html }),
  });
  return { sent: response.ok };
}
