// Dependency-free PDF certificate generator (Member 2/3 — User Certificates).
//
// Builds a one-page, landscape A4 certificate using the 14 standard PDF fonts, so it needs no
// npm package and no font files. Returns a Node Buffer you can attach to an email or stream to
// the browser.
//
// Limitation: the standard PDF fonts only cover Latin characters (WinAnsi). Names written in
// another script (e.g. Arabic) are printed using the account's username instead — see
// pdfSafeName(). Embedding a Unicode font (e.g. with pdfkit + Amiri) would lift this.

// Glyph widths (1/1000 em) for ASCII 32..126 — from the Adobe AFM files.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

const FONTS = { F1: "Helvetica", F2: "Helvetica-Bold", F3: "Times-Italic", F4: "Times-BoldItalic" };

// Map a JS string to WinAnsi bytes (Latin-1 + a few typographic characters).
const SPECIAL = { "–": 150, "—": 151, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "…": 133, "€": 128 };
function toWinAnsi(str) {
  const out = [];
  for (const ch of String(str ?? "")) {
    const c = ch.codePointAt(0);
    if (SPECIAL[ch]) out.push(SPECIAL[ch]);
    else if (c >= 32 && c <= 126) out.push(c);
    else if (c >= 160 && c <= 255) out.push(c);
    else out.push(63); // "?"
  }
  return out;
}
export const isPdfSafe = (s) => [...String(s || "")].every((ch) => {
  const c = ch.codePointAt(0);
  return SPECIAL[ch] || (c >= 32 && c <= 126) || (c >= 160 && c <= 255);
});
// The name to print: the real name if the standard fonts can draw it, otherwise a readable fallback.
export function pdfSafeName(name, fallback) {
  if (name && isPdfSafe(name)) return name.trim();
  const fb = String(fallback || "").trim();
  return fb && isPdfSafe(fb) ? fb : "HackHub Member";
}

function textWidth(str, font, size) {
  const table = font === "F2" ? HELV_B : font === "F1" ? HELV : null;
  let w = 0;
  for (const b of toWinAnsi(str)) {
    if (table && b >= 32 && b <= 126) w += table[b - 32];
    else w += table ? 556 : 500; // Times / accented letters: close-enough average
  }
  return (w * size) / 1000;
}
// PDF string literal with escapes, as raw bytes.
function pdfString(str) {
  const bytes = toWinAnsi(str);
  let s = "(";
  for (const b of bytes) {
    if (b === 40 || b === 41 || b === 92) s += "\\" + String.fromCharCode(b);
    else if (b < 32 || b > 126) s += "\\" + b.toString(8).padStart(3, "0");
    else s += String.fromCharCode(b);
  }
  return s + ")";
}
function wrap(str, font, size, maxWidth) {
  const words = String(str || "").split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? cur + " " + w : w;
    if (textWidth(next, font, size) <= maxWidth || !cur) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

const rgb = (hex) => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3)).join(" ");
};

const TITLES = {
  winner: "CERTIFICATE OF ACHIEVEMENT",
  participant: "CERTIFICATE OF PARTICIPATION",
  judge: "CERTIFICATE OF APPRECIATION",
  mentor: "CERTIFICATE OF APPRECIATION",
  organizer: "CERTIFICATE OF APPRECIATION",
  admin: "CERTIFICATE OF APPRECIATION",
};
const PLACE = { 1: "1st Place", 2: "2nd Place", 3: "3rd Place" };

// What the certificate says, by role.
export function certificateWording({ role, place, hackathonTitle, teamName, projectTitle }) {
  // Avoid "the "AI Hackathon" hackathon" when the title already says it.
  const ev = /hackathon/i.test(hackathonTitle || "") ? `"${hackathonTitle}"` : `"${hackathonTitle}" hackathon`;
  switch (role) {
    case "participant":
      if (place && PLACE[place]) {
        return `for winning ${PLACE[place]} in the ${ev}` +
          (projectTitle ? ` with the project "${projectTitle}"` : "") + (teamName ? ` as a member of team "${teamName}"` : "") + ".";
      }
      return `for actively participating in the ${ev}` +
        (projectTitle ? ` and submitting the project "${projectTitle}"` : "") + (teamName ? ` as a member of team "${teamName}"` : "") + ".";
    case "judge": return `in recognition of serving as a Judge at the ${ev} and for the time and expertise given to evaluating the teams' projects.`;
    case "mentor": return `in recognition of serving as a Mentor at the ${ev} and for guiding and supporting the participating teams.`;
    case "organizer": return `in recognition of organizing the ${ev} and making the event a success.`;
    case "admin": return `in recognition of administering and overseeing the ${ev} on the HackHub platform.`;
    default: return `for contributing to the ${ev}.`;
  }
}

// The predefined handwritten signature, drawn as vector strokes so it is crisp at any zoom
// and exactly the same on every certificate. Sits above the left signature line.
function drawSignature(ops, color) {
  ops.push("q", `${rgb(color)} RG`, "1.3 w 1 J 1 j");
  ops.push([
    "142 121 m",
    "150 150 164 154 160 129 c",
    "157 113 170 116 178 132 c",
    "186 148 197 141 192 124 c",
    "189 115 204 118 212 133 c",
    "218 146 229 144 226 126 c",
    "224 114 240 116 250 130 c",
    "258 141 268 140 272 126 c",
    "275 116 289 117 302 129 c",
    "S",
    "152 117 m 200 107 262 109 314 121 c S",
    "236 140 m 240 142 243 141 244 138 c S",
  ].join("\n"));
  ops.push("Q");
}
// A small circular seal (two rings) centred on (cx, cy).
function drawSeal(ops, cx, cy, ring, inner) {
  const circle = (r) => {
    const k = 0.5523 * r;
    return `${cx + r} ${cy} m ${cx + r} ${cy + k} ${cx + k} ${cy + r} ${cx} ${cy + r} c ` +
      `${cx - k} ${cy + r} ${cx - r} ${cy + k} ${cx - r} ${cy} c ` +
      `${cx - r} ${cy - k} ${cx - k} ${cy - r} ${cx} ${cy - r} c ` +
      `${cx + k} ${cy - r} ${cx + r} ${cy - k} ${cx + r} ${cy} c`;
  };
  ops.push("q", `${rgb(ring)} RG`, "2 w", circle(30), "S", `${rgb(inner)} RG`, "0.7 w", circle(25), "S", "Q");
}

/**
 * @param {object} c
 *   recipientName, role ("participant"|"judge"|"mentor"|"organizer"|"admin"),
 *   place (1|2|3|null), hackathonTitle, startDate, endDate, location,
 *   teamName, projectTitle, issuedAt (Date), code (verification code),
 *   signerName, signerTitle (the default signature's caption), seal (digital-seal fingerprint)
 * @returns {Buffer}
 */
export function buildCertificatePdf(c) {
  const W = 842, H = 595; // A4 landscape, points
  const isWinner = c.role === "participant" && PLACE[c.place];
  const title = isWinner ? TITLES.winner : (TITLES[c.role] || TITLES.participant);
  const navy = "#1f3a68", blue = "#5B8FCF", gold = "#C9A227", grey = "#555555";
  const ops = [];
  const fill = (hex) => ops.push(`${rgb(hex)} rg`);
  const stroke = (hex) => ops.push(`${rgb(hex)} RG`);
  const rect = (x, y, w, h, mode = "f") => ops.push(`${x} ${y} ${w} ${h} re ${mode}`);
  const text = (str, x, y, font, size, color) => {
    fill(color);
    ops.push(`BT /${font} ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${pdfString(str)} Tj ET`);
  };
  const center = (str, y, font, size, color) => text(str, (W - textWidth(str, font, size)) / 2, y, font, size, color);
  const line = (x1, y1, x2, y2, width, hex) => { stroke(hex); ops.push(`${width} w ${x1} ${y1} m ${x2} ${y2} l S`); };

  // Background + frame
  fill("#FFFFFF"); rect(0, 0, W, H);
  fill("#F4F8FD"); rect(22, 22, W - 44, H - 44);
  stroke(navy); ops.push("4 w"); rect(22, 22, W - 44, H - 44, "S");
  stroke(isWinner ? gold : blue); ops.push("1.5 w"); rect(32, 32, W - 64, H - 64, "S");
  // Corner accents
  fill(isWinner ? gold : blue);
  for (const [x, y] of [[32, H - 52], [W - 52, H - 52], [32, 32], [W - 52, 32]]) rect(x, y, 20, 20);
  // Top band
  fill(navy); rect(32, H - 118, W - 64, 56);
  center("HackHub", H - 98, "F2", 26, "#FFFFFF");

  center(title, H - 168, "F2", 28, navy);
  line(W / 2 - 160, H - 182, W / 2 + 160, H - 182, 1.2, isWinner ? gold : blue);
  center("This certificate is proudly presented to", H - 215, "F3", 16, grey);

  // Recipient name (shrink to fit)
  let size = 40;
  while (size > 18 && textWidth(c.recipientName, "F2", size) > W - 160) size -= 2;
  center(c.recipientName, H - 268, "F2", size, navy);
  line(W / 2 - 220, H - 280, W / 2 + 220, H - 280, 0.8, grey);

  if (isWinner) center(`${PLACE[c.place]}`.toUpperCase(), H - 308, "F2", 18, gold);

  const body = certificateWording(c);
  const lines = wrap(body, "F1", 15, W - 220);
  let y = isWinner ? H - 340 : H - 318;
  for (const l of lines.slice(0, 4)) { center(l, y, "F1", 15, "#222222"); y -= 22; }

  const when = [c.startDate && c.endDate ? `${c.startDate} to ${c.endDate}` : "", c.location || ""].filter(Boolean).join("  |  ");
  if (when) center(when, y - 6, "F3", 13, grey);

  // Signature blocks. Left: the default digital signature (identical on every certificate),
  // with the authorized signatory's name and position under the line. Right: date of issue.
  const sigY = 112;
  line(120, sigY, 320, sigY, 0.8, navy);
  line(W - 320, sigY, W - 120, sigY, 0.8, navy);
  drawSignature(ops, navy);
  const signerName = c.signerName || "Hackathon Director";
  const signerTitle = c.signerTitle || "SmartHack Organizing Committee";
  text(signerName, 220 - textWidth(signerName, "F2", 11) / 2, sigY - 15, "F2", 11, navy);
  text(signerTitle, 220 - textWidth(signerTitle, "F1", 9.5) / 2, sigY - 28, "F1", 9.5, grey);
  const issued = (c.issuedAt instanceof Date ? c.issuedAt : new Date(c.issuedAt || Date.now())).toISOString().slice(0, 10);
  text("Date of issue", W - 220 - textWidth("Date of issue", "F1", 11) / 2, sigY - 16, "F1", 11, grey);
  text(issued, W - 220 - textWidth(issued, "F2", 16) / 2, sigY + 8, "F2", 16, navy);

  // Round "digitally signed" seal between the two blocks
  drawSeal(ops, W / 2, 104, isWinner ? gold : blue, navy);
  center("DIGITALLY", 109, "F2", 7, navy);
  center("SIGNED", 100, "F2", 7, navy);

  // Verification code + seal fingerprint
  if (c.code) center(`Certificate ID: ${c.code}  -  verify at /verify-certificate/${c.code}`, 52, "F1", 9, grey);
  if (c.seal) center(`Digital seal: ${c.seal}`, 40, "F1", 7.5, grey);

  const content = ops.join("\n");

  // ---- Assemble the PDF file ----
  const objects = [];
  objects.push("<< /Type /Catalog /Pages 2 0 R >>");
  objects.push("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  const fontRefs = Object.keys(FONTS).map((k, i) => `/${k} ${5 + i} 0 R`).join(" ");
  objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << ${fontRefs} >> >> /Contents 4 0 R >>`);
  objects.push(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
  for (const base of Object.values(FONTS)) {
    objects.push(`<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`);
  }
  const info = `<< /Title ${pdfString(`${title} - ${c.recipientName}`)} /Producer (HackHub) >>`;
  objects.push(info);

  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) out += `${String(off).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
