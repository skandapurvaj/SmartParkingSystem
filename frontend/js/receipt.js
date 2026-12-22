/* Shared Digital Receipt & Offline QR Code Renderer (Park-Smart 2.0)
 * QR code encodes ONLY the opaque verifiable qrRef (never PII/passwords/cards).
 */
const ReceiptView = (() => {
  function esc(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function renderQrHtml(refText) {
    if (!refText) return "";
    if (typeof qrcode === "function") {
      try {
        const qr = qrcode(0, "M");
        qr.addData(refText);
        qr.make();
        return qr.createSvgTag(4, 2);
      } catch (_) {}
    }
    return `<div style="font-family:monospace;font-size:11px;padding:10px;border:1px dashed #64748b;border-radius:8px;">QR Ref: ${esc(refText)}</div>`;
  }

  function buildHtml(r) {
    const verifyPayload = r.qrRef ? `${window.location.origin}/api/receipts/verify/${r.qrRef}` : (r.receiptId || "");
    const durStr = r.parkedDurationFormatted || `${Math.floor((r.parkedDurationSeconds || 0) / 60)} min`;
    return `
      <div class="receipt-sheet" style="background:var(--bg-subtle);border:2px dashed var(--border);border-radius:14px;padding:20px;">
        <div style="text-align:center;margin-bottom:14px;">
          <div style="font-size:11px;font-weight:800;letter-spacing:0.12em;color:var(--primary);text-transform:uppercase;">Park-Smart 2.0 Digital Receipt</div>
          <h3 style="margin:3px 0;font-size:20px;">Payment Confirmed</h3>
          <div style="font-family:monospace;font-size:12px;color:var(--text-muted);">${esc(r.receiptId || "")}</div>
        </div>
        <div class="receipt-row"><span>Transaction Ref</span><strong class="mono">${esc(r.transactionRef || "-")}</strong></div>
        <div class="receipt-row"><span>Customer</span><strong>${esc(r.customerName || "Valued Customer")}</strong></div>
        <div class="receipt-row"><span>Vehicle</span><strong class="mono">${esc(r.registrationNumber || "-")} (${esc(r.vehicleType || "")})</strong></div>
        <div class="receipt-row"><span>Slot ID</span><strong class="mono">${esc(r.slotId || "-")}</strong></div>
        <div class="receipt-row"><span>Entry Time</span><span class="mono">${esc(r.entryTime || "-")}</span></div>
        <div class="receipt-row"><span>Exit Time</span><span class="mono">${esc(r.exitTime || "-")}</span></div>
        <div class="receipt-row"><span>Parked Duration</span><strong>${esc(durStr)}</strong></div>
        <div class="receipt-row"><span>Wait Time (Free)</span><span>${Math.floor((r.waitDurationSeconds || 0) / 60)}m ${(r.waitDurationSeconds || 0) % 60}s</span></div>
        <div class="receipt-row"><span>Method & Status</span><span class="badge badge-green">${esc(r.paymentMethod || "DEMO_UPI")} · ${esc(r.paymentStatus || "SUCCESS")}</span></div>
        <div class="receipt-row total"><span>Total Paid</span><span>${esc(r.symbol || "₹")}${Number(r.totalCharges || 0).toFixed(2)}</span></div>
        <div style="text-align:center;margin-top:16px;">
          <div style="display:inline-block;padding:10px;background:#fff;border-radius:10px;box-shadow:0 4px 12px rgba(0,0,0,0.08);">
            ${renderQrHtml(verifyPayload)}
          </div>
          <div style="font-size:10.5px;color:var(--text-muted);margin-top:6px;" class="mono">${esc(r.qrRef || "Academic receipt reference")}</div>
          <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">Academic simulation receipt · Scan QR to verify via backend endpoint</div>
        </div>
      </div>
    `;
  }

  return { buildHtml, renderQrHtml };
})();
