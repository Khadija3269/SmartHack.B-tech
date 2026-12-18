import express from "express";
import cors from "cors";
import mongoose from "mongoose";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getSmartAnswer } from "./ai.js";
//

import Users from "./models/Users.js";
import Hackathon from "./models/Hackathon.js";
import Registration from "./models/Registration.js";
import Submission from "./models/Submission.js";
import Evaluation from "./models/Evaluation.js";
import Assignment from "./models/Assignment.js";
import MentorAssignment from "./models/MentorAssignment.js";
import Question from "./models/Question.js";
import PasswordReset from "./models/PasswordReset.js";
import Announcement from "./models/Announcement.js";
import Category from "./models/Category.js";
import ScoringConfig from "./models/ScoringConfig.js";
import DiscussionPost from "./models/DiscussionPost.js";
import EventFeedback from "./models/EventFeedback.js";
import Team from "./models/Team.js";
import TeamInvite from "./models/TeamInvite.js";
import MentorMessage from "./models/MentorMessage.js";
import MentorFile from "./models/MentorFile.js";
import Certificate from "./models/Certificate.js";
import FileShare from "./models/FileShare.js";
import Notification from "./models/Notification.js";
import {
  validateHackathon, parseTeamSize, teamLimitsFor, teamSizeProblem, deadlinePassed,
  rangesOverlap, validateFileUpload, MAX_CATEGORIES, hackathonStatus, readyToClose,
  effectiveClosingDate, hackathonCategories, specializationMatches, validateMentorFile,
  validateMentorFileMeta, fileKind, MENTOR_MAX_FILES,
} from "./validation.js";
import { buildCertificatePdf, pdfSafeName } from "./certificatePdf.js";
import crypto from "node:crypto";
import nodemailer from "nodemailer";

import dns from "node:dns";
dns.setServers(["8.8.8.8","1.1.1.1"]);
dotenv.config();
const app = express();
// Content-Disposition is exposed so the browser can read file names of certificate / mentor-file downloads.
app.use(cors({ exposedHeaders: ["Content-Disposition"] }));
app.use(express.json({ limit: "20mb" }));

const PORT = process.env.PORT || 5000;
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/hackhub";
const JWT_SECRET = process.env.JWT_SECRET || "change-me";

// ---- Helpers ----
const norm = (s) => (s || "").toString().trim().toLowerCase();
const toClient = (doc) => {
  if (!doc) return doc;
  const o = doc.toObject ? doc.toObject() : { ...doc };
  o.id = String(o._id);
  if (o.createdAt instanceof Date) o.createdAt = o.createdAt.getTime();
  delete o._id; delete o.__v;
  return o;
};
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => {
  console.error(e);
  res.status(500).json({ error: e.message || "Server error" });
});

// ---- Categories & permissions ----
// Categories live in the database and are managed by admins. These are only the
// starting set, inserted the first time the server runs against an empty collection.
const DEFAULT_CATEGORIES = ["Mobile", "Web", "AI", "Data Science", "Cybersecurity", "Game Development"];
const cleanCategoryName = (s) => (s || "").toString().trim().replace(/\s+/g, " ");
const categoryKey = (s) => cleanCategoryName(s).toLowerCase();

async function getCategoryNames() {
  const list = await Category.find().sort({ name: 1 }).lean();
  return list.map((c) => c.name);
}
// Returns the canonical (stored) name for a category, or null if it doesn't exist.
async function resolveCategory(name) {
  const key = categoryKey(name);
  if (!key) return null;
  const c = await Category.findOne({ key }).lean();
  return c ? c.name : null;
}
// Keeps only names that exist, mapped to their canonical spelling, without duplicates.
async function cleanCategories(arr) {
  const byKey = new Map((await getCategoryNames()).map((n) => [categoryKey(n), n]));
  return [...new Set((Array.isArray(arr) ? arr : []).map((c) => byKey.get(categoryKey(c))).filter(Boolean))];
}
// First run: seed the defaults, plus any category already used by existing
// hackathons/organizers so older data keeps working after upgrading.
async function ensureCategories() {
  if (await Category.countDocuments()) return;
  const used = new Set(DEFAULT_CATEGORIES);
  (await Hackathon.distinct("category")).forEach((c) => c && used.add(cleanCategoryName(c)));
  (await Users.distinct("categories")).forEach((c) => c && used.add(cleanCategoryName(c)));
  const seen = new Set();
  for (const name of used) {
    if (!name || seen.has(categoryKey(name))) continue;
    seen.add(categoryKey(name));
    await Category.create({ name, key: categoryKey(name), createdBy: "system" });
  }
}

// Loads the *current* user record (so admin changes to an organizer's
// categories apply immediately, without waiting for the JWT to expire).
async function loadActor(req) {
  const u = await Users.findById(req.user.id).lean();
  return u || null;
}
// Admins can manage everything; organizers only hackathons in their categories.
const canManageCategory = (actor, category) =>
  !!actor && (actor.role === "admin" || (actor.role === "organizer" && (actor.categories || []).includes(category)));
async function canManageHackathon(actor, hackathonId) {
  if (!actor) return false;
  if (actor.role === "admin") return true;
  if (!mongoose.isValidObjectId(hackathonId)) return false;
  const h = await Hackathon.findById(hackathonId).lean();
  return !!h && canManageCategory(actor, h.category);
}
// Member 1 — multiple categories. Returns { primary, categories } (canonical names, primary first)
// or { error }. Organizers may only use categories assigned to them.
async function resolveHackathonCategories(actor, primaryName, extra) {
  const primary = await resolveCategory(primaryName);
  if (!primary) return { error: "A valid category is required." };
  const all = await cleanCategories([primary, ...(Array.isArray(extra) ? extra : [])]);
  if (all.length > MAX_CATEGORIES) return { error: `A hackathon can have at most ${MAX_CATEGORIES} categories.` };
  const notMine = all.find((c) => !canManageCategory(actor, c));
  if (notMine) return { error: `You are not assigned to the "${notMine}" category.`, status: 403 };
  return { primary, categories: all };
}

// ---- Archiving ----
// A hackathon is archived automatically once its end date has passed
// (and can also be archived manually before then).
const todayStr = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, server-local
async function archiveEndedHackathons() {
  await Hackathon.updateMany(
    { archived: { $ne: true }, endDate: { $nin: ["", null], $lt: todayStr() } },
    { $set: { archived: true, archivedAt: new Date(), archivedReason: "ended" } }
  );
}

// Member 3 — Ending notification. Once a hackathon reaches its closing date (and hasn't been
// closed), every active admin gets an in-app notification and an email asking them to close it.
// Each hackathon is announced once (closingNotifiedAt).
async function notifyClosingDates() {
  const today = todayStr();
  const due = (await Hackathon.find({ closed: { $ne: true }, closingNotifiedAt: null, archivedReason: { $ne: "deleted" } }).lean())
    .filter((h) => readyToClose(h, today));
  if (!due.length) return;
  const admins = await Users.find({ role: "admin", status: "Active" }).lean();
  for (const h of due) {
    await Hackathon.updateOne({ _id: h._id, closingNotifiedAt: null }, { $set: { closingNotifiedAt: new Date() } });
    for (const a of admins) {
      notify(a, {
        key: `closing-${h._id}`,
        type: "hackathon",
        title: "Hackathon ready to close ⏰",
        message: `"${h.title}" reached its closing date (${effectiveClosingDate(h)}). Certificates go out automatically once judging is finished — or close it now.`,
        link: "/admin-dashboard",
        email: {
          subject: `HackHub — "${h.title}" has reached its closing date`,
          text: `Hi ${a.name},\n\n"${h.title}" (${h.startDate} → ${h.endDate}) reached its closing date on ${effectiveClosingDate(h)}.\n\nHackHub will close it and email the certificates automatically as soon as every project is judged (or ${AUTO_CLOSE_GRACE_DAYS} days after the closing date). To close it earlier, open the Admin Dashboard and choose "Close hackathon".\n\n— HackHub`,
        },
      });
    }
  }
}
async function hourlyJobs() {
  await archiveEndedHackathons();
  await notifyClosingDates();
  await autoCloseCompleted();
}

// ---- Auth middleware ----
// Verifies the JWT sent in the Authorization: Bearer <token> header and
// attaches the decoded payload ({ id, role }) to req.user.
const requireAuth = (req, res, next) => {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing auth token." });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
};

// Restricts a route to specific roles. Must run after requireAuth.
const requireRole = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ error: "You don't have permission to do that." });
  }
  next();
};

// ---- Shared AI helper ----
// Tries Anthropic, then Gemini, then OpenAI (whichever key is configured),
// returning the model's text reply, or null if none are configured/working
// so callers can fall back to a local answer.
async function callAiText(systemPrompt, userMessage) {
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  const OPENAI_KEY = process.env.OPENAI_API_KEY;
  const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;
  try {
    if (ANTHROPIC_KEY) {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: 1000, system: systemPrompt, messages: [{ role: "user", content: userMessage }] }),
      });
      const data = await r.json();
      if (r.ok) return data?.content?.map((b) => b.text || "").join("").trim();
      console.error("Anthropic API error:", r.status, JSON.stringify(data));
    }
    if (GEMINI_KEY) {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${GEMINI_KEY}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: systemPrompt }] }, contents: [{ role: "user", parts: [{ text: userMessage }] }] }),
      });
      const data = await r.json();
      if (r.ok) return data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("").trim();
      console.error("Gemini API error:", r.status, JSON.stringify(data));
    }
    if (OPENAI_KEY) {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${OPENAI_KEY}` },
        body: JSON.stringify({ model: "gpt-4o-mini", messages: [{ role: "system", content: systemPrompt }, { role: "user", content: userMessage }] }),
      });
      const data = await r.json();
      if (r.ok) return data?.choices?.[0]?.message?.content?.trim();
      console.error("OpenAI API error:", r.status, JSON.stringify(data));
    }
  } catch (e) {
    console.error("External AI request threw an exception:", e.message);
  }
  return null;
}

// ---- Sentiment analysis (M2F3) ----
// Cheap keyword fallback used only if no AI provider is configured/working,
// so the feature still works out of the box.
const POSITIVE_WORDS = ["great", "good", "amazing", "excellent", "love", "loved", "awesome", "fantastic", "helpful", "smooth", "enjoyed", "fun", "perfect", "best", "well organized", "nice", "wonderful"];
const NEGATIVE_WORDS = ["bad", "terrible", "poor", "confusing", "disorganized", "awful", "hate", "hated", "worst", "broken", "slow", "frustrating", "disappointing", "boring", "unclear", "messy"];
function naiveSentiment(text) {
  const t = text.toLowerCase();
  let score = 0;
  POSITIVE_WORDS.forEach((w) => { if (t.includes(w)) score++; });
  NEGATIVE_WORDS.forEach((w) => { if (t.includes(w)) score--; });
  if (score > 0) return "positive";
  if (score < 0) return "negative";
  return "neutral";
}
async function classifySentiment(text) {
  if (!text || !text.trim()) return null;
  const sysPrompt = "Classify the sentiment of the user's feedback comment as exactly one word: positive, neutral, or negative. Respond with only that single word, lowercase, nothing else.";
  const raw = await callAiText(sysPrompt, text);
  const word = (raw || "").toLowerCase().replace(/[^a-z]/g, "");
  if (["positive", "neutral", "negative"].includes(word)) return word;
  return naiveSentiment(text);
}

// ---- Seed default hackathons once ----
const SEED = [
  { _id: new mongoose.Types.ObjectId("000000000000000000000001"), title: "AI Innovative Hackathon", theme: "Artificial Intelligence", startDate: "2026-03-09", endDate: "2026-03-11", location: "Sultan Qaboos University", duration: "48 Hours", description: "The AI Innovative Hackathon brings together students and innovators to create AI-powered solutions for real-world challenges.", teamSize: "2–5 members", rewards: "Certificates and prizes for the top teams.", category: "AI", organizerEmail: "system" },
  { _id: new mongoose.Types.ObjectId("000000000000000000000002"), title: "Smart City Hackathon", theme: "Smart Cities", startDate: "2026-04-12", endDate: "2026-04-13", location: "Muscat Innovation Hub", duration: "36 Hours", description: "Build smart, sustainable solutions for urban challenges.", teamSize: "3–5 members", rewards: "Cash prizes and mentorship.", category: "Web", organizerEmail: "system" },
  { _id: new mongoose.Types.ObjectId("000000000000000000000003"), title: "HealthTech Hackathon", theme: "Healthcare Innovation", startDate: "2026-05-20", endDate: "2026-05-22", location: "Oman Medical College", duration: "48 Hours", description: "Innovate at the intersection of healthcare and technology.", teamSize: "2–4 members", rewards: "Internship offers and prize money.", category: "AI", organizerEmail: "system" },
];
async function ensureSeed() {
  for (const s of SEED) {
    const exists = await Hackathon.findById(s._id).lean();
    if (!exists) await Hackathon.create(s);
  }
}

// ---- Connect ----
mongoose.connect(MONGO_URI)
  .then(async () => {
    console.log("MongoDB connected");
    // Drop legacy unique index on hackathonId so multiple judges can be assigned
    try { await Assignment.collection.dropIndex("hackathonId_1"); } catch (e) { }
    try { await Assignment.syncIndexes(); } catch (e) { }
    // One evaluation per judge per submission; one team name per hackathon.
    // (If old data already has duplicates the unique index can't build — the API still enforces the rule.)
    try { await Evaluation.syncIndexes(); } catch (e) { console.warn("Evaluation index:", e.message); }
    try { await Team.syncIndexes(); } catch (e) { console.warn("Team index:", e.message); }
    await ensureSeed();
    await ensureCategories();
    await hourlyJobs().catch((e) => console.error("Startup jobs:", e.message));
    // Archive ended hackathons and announce closing dates every hour.
    setInterval(() => hourlyJobs().catch((e) => console.error("Hourly jobs:", e.message)), 60 * 60 * 1000);
  })
  .catch(err => console.error("Mongo error:", err.message));

app.get("/", (req, res) => res.json({ ok: true, name: "HackHub API" }));

// ---- Email helper ----
// The transporter is created once and reused (creating one per email was slow, and with no SMTP
// settings it created a new Ethereal test account every time).
let transporterPromise = null;
function getTransporter() {
  if (!transporterPromise) {
    transporterPromise = (async () => {
      if (process.env.EMAIL_USER && process.env.EMAIL_PASS) {
        console.log("Using SMTP user:", process.env.EMAIL_USER);
        return nodemailer.createTransport({
          service: "gmail",
          auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
        });
      }
      const testAccount = await nodemailer.createTestAccount();
      return nodemailer.createTransport({
        host: testAccount.smtp.host,
        port: testAccount.smtp.port,
        secure: testAccount.smtp.secure,
        auth: { user: testAccount.user, pass: testAccount.pass },
      });
    })().catch((e) => { transporterPromise = null; throw e; });
  }
  return transporterPromise;
}
async function sendEmail({ to, subject, text, html, attachments }) {
  if (process.env.NODE_ENV === "test" && !process.env.SEND_TEST_EMAIL) return { skipped: true };
  const transporter = await getTransporter();
  const info = await transporter.sendMail({
    from: `"HackHub" <${process.env.EMAIL_USER || 'noreply@hackhub.com'}>`,
    to, subject, text, html, attachments,
  });
  console.log(`Email sent to ${to} — subject: ${subject}`);
  const preview = nodemailer.getTestMessageUrl(info);
  if (preview) console.log("Ethereal URL:", preview);
  return info;
}

// ---- Notifications (Member 3 — Email Notifications) ----
// One call = an in-app notification (shown in the bell) + an email, for one user.
// Never throws and never blocks the request: email problems are only logged.
const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const textToHtml = (t) => escapeHtml(t).replace(/\n/g, "<br>");
function notify(user, { key = "", type = "info", title, message, link = null, email = null, inApp = true }) {
  const to = norm(user?.email);
  if (!to) return;
  (async () => {
    if (inApp) {
      if (key && (await Notification.exists({ email: to, key }))) return; // already told them
      await Notification.create({ email: to, key, type, title, message, link });
    }
    if (email && (!user.status || user.status === "Active")) {
      const text = email.text || `Hi ${user.name || to},\n\n${message}\n\n— HackHub`;
      await sendEmail({ to, subject: email.subject || `HackHub — ${title}`, text, html: email.html || `<p>${textToHtml(text)}</p>`, attachments: email.attachments });
    }
  })().catch((e) => console.error(`Notification to ${to} failed:`, e.message));
}
// Same message for many users (looked up by email).
async function notifyEmails(emails, payload) {
  const list = [...new Set((emails || []).map(norm).filter(Boolean))];
  if (!list.length) return;
  const users = await Users.find({ email: { $in: list } }).lean();
  users.forEach((u) => notify(u, typeof payload === "function" ? payload(u) : payload));
}
const registeredEmails = async (hackathonId) =>
  (await Registration.find({ hackathonId: String(hackathonId) }).lean()).map((r) => r.participantEmail);
const adminUsers = () => Users.find({ role: "admin", status: "Active" }).lean();

// ---- Auth ----
app.post("/api/register", wrap(async (req, res) => {
  const { name, fullName, email, password, role, organization, bio, experience, reason, cvName, cvData, categories, specializations } = req.body;
  const displayName = name || fullName;
  if (!displayName || !email || !password) return res.status(400).json({ error: "Missing fields" });
  if (!isEmail(norm(email))) return res.status(400).json({ error: "Please enter a valid email address." });
  const exists = await Users.findOne({ email: norm(email) });
  if (exists) return res.status(400).json({ error: "An account with this email already exists." });
  const hash = await bcrypt.hash(password, 10);
  const userRole = role || "participant";
  const isPro = ["judge", "mentor", "organizer", "admin"].includes(userRole);
  const status = isPro ? "Pending" : "Active";
  if (isPro) {
    if (!bio || !experience || !reason) return res.status(400).json({ error: "Bio, experience and reason are required for this role." });
    if (!cvData || !cvName) return res.status(400).json({ error: "CV file is required for this role." });
  }
  const orgCategories = userRole === "organizer" ? await cleanCategories(categories) : [];
  if (userRole === "organizer" && !orgCategories.length) {
    return res.status(400).json({ error: "Please select at least one category you will organize." });
  }
  // Judges and mentors list their areas of expertise so they can be matched to hackathons.
  const specs = ["judge", "mentor"].includes(userRole) ? cleanSpecializations(specializations) : [];
  if (userRole === "judge" && !specs.length) {
    return res.status(400).json({ error: "Please add at least one area of specialization (e.g. AI, Web, Cybersecurity)." });
  }
  const defaultUsername = norm(email).split("@")[0];
  const user = await Users.create({
    name: displayName, username: defaultUsername, email: norm(email), password: hash,
    role: userRole, organization: organization || "", status,
    bio: bio || "", experience: experience || "", reason: reason || "",
    cvName: cvName || "", cvData: cvData || "", categories: orgCategories, specializations: specs,
  });
  // Tell the admins a professional account is waiting for review.
  if (isPro) {
    for (const a of await adminUsers()) {
      notify(a, { key: `pending-${user.email}`, type: "user", title: "New application to review 👤",
        message: `${displayName} applied to join as a ${userRole}.`, link: "/manage-users" });
    }
  }

  // Send registration confirmation email (fire-and-forget)
  try {
    if (isPro) {
      const reviewerLabel = userRole === "admin" ? "a super-admin" : "an admin";
      await sendEmail({
        to: user.email,
        subject: "HackHub — Registration received, pending review",
        text: `Hi ${displayName},\n\nThanks for registering on HackHub as a ${userRole}. Your application has been received and is now pending review by ${reviewerLabel}. You'll receive another email once a decision has been made.\n\n— The HackHub Team`,
        html: `<p>Hi ${displayName},</p><p>Thanks for registering on <b>HackHub</b> as a <b>${userRole}</b>. Your application has been received and is now <b>pending review</b> by ${reviewerLabel}.</p><p>You'll receive another email once a decision has been made.</p><p>— The HackHub Team</p>`,
      });
    } else {
      await sendEmail({
        to: user.email,
        subject: "Welcome to HackHub 🎉",
        text: `Hi ${displayName},\n\nWelcome to HackHub! Your account has been created successfully. You can now log in and start joining hackathons.\n\n— The HackHub Team`,
        html: `<p>Hi ${displayName},</p><p>Welcome to <b>HackHub</b>! Your account has been created successfully. You can now log in and start joining hackathons.</p><p>— The HackHub Team</p>`,
      });
    }
  } catch (e) { console.error("Registration email failed:", e.message); }

  res.json({ id: String(user._id), fullName: user.name, name: user.name, username: user.username, email: user.email, role: user.role, organization: user.organization, status: user.status, categories: user.categories, specializations: user.specializations || [] });
}));

// Approve / reject a pending professional account
app.post("/api/users/:email/decision", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const { decision, reason } = req.body; // "approved" | "rejected"
  const user = await Users.findOne({ email: norm(req.params.email) });
  if (!user) return res.status(404).json({ error: "User not found" });
  if (decision === "approved") { user.status = "Active"; user.rejectionReason = ""; }
  else if (decision === "rejected") { user.status = "Rejected"; user.rejectionReason = reason || ""; }
  else return res.status(400).json({ error: "Invalid decision" });
  await user.save();

  // Notify the user by email
  try {
    if (decision === "approved") {
      await sendEmail({
        to: user.email,
        subject: "HackHub — Your account has been approved ✅",
        text: `Hi ${user.name},\n\nGood news! Your ${user.role} account on HackHub has been approved by the admin. You can now log in and start using the platform.\n\n— The HackHub Team`,
        html: `<p>Hi ${user.name},</p><p>Good news! Your <b>${user.role}</b> account on <b>HackHub</b> has been <b style="color:#16a34a">approved</b> by the admin. You can now log in and start using the platform.</p><p>— The HackHub Team</p>`,
      });
    } else {
      const reasonLine = reason ? `\n\nReason: ${reason}` : "";
      const reasonHtml = reason ? `<p><b>Reason:</b> ${reason}</p>` : "";
      await sendEmail({
        to: user.email,
        subject: "HackHub — Your application was not approved",
        text: `Hi ${user.name},\n\nWe're sorry to inform you that your ${user.role} application on HackHub has been rejected by the admin.${reasonLine}\n\nYou may contact support if you have any questions.\n\n— The HackHub Team`,
        html: `<p>Hi ${user.name},</p><p>We're sorry to inform you that your <b>${user.role}</b> application on <b>HackHub</b> has been <b style="color:#dc2626">rejected</b> by the admin.</p>${reasonHtml}<p>You may contact support if you have any questions.</p><p>— The HackHub Team</p>`,
      });
    }
  } catch (e) { console.error("Decision email failed:", e.message); }

  res.json({ ok: true });
}));

// Download a user's CV (returns base64 data URL)
app.get("/api/users/:email/cv", wrap(async (req, res) => {
  const user = await Users.findOne({ email: norm(req.params.email) }).lean();
  if (!user || !user.cvData) return res.status(404).json({ error: "No CV uploaded" });
  res.json({ cvName: user.cvName || "cv", cvData: user.cvData });
}));

app.post("/api/login", wrap(async (req, res) => {
  const { email, password } = req.body;
  const user = await Users.findOne({ email: norm(email) });
  if (!user) return res.status(400).json({ error: "Invalid email or password." });
  const ok = await bcrypt.compare(password, user.password);
  if (!ok) return res.status(400).json({ error: "Invalid email or password." });
  if (user.status === "Blocked") return res.status(403).json({ error: "This account has been blocked." });
  if (user.status === "Pending") return res.status(403).json({ error: "Your account is pending admin approval." });
  if (user.status === "Rejected") return res.status(403).json({ error: "Your account has been rejected by the admin." });
  const token = jwt.sign({ id: user._id, role: user.role, email: user.email }, JWT_SECRET, { expiresIn: "7d" });
  res.json({ token, user: mapUser(user) });
}));

// Change password
app.post("/api/change-password", wrap(async (req, res) => {
  const { email, oldPassword, newPassword } = req.body;
  const user = await Users.findOne({ email: norm(email) });
  if (!user) return res.status(400).json({ error: "User not found" });
  const ok = await bcrypt.compare(oldPassword, user.password);
  if (!ok) return res.status(400).json({ error: "Current password is incorrect" });
  user.password = await bcrypt.hash(newPassword, 10);
  await user.save();
  res.json({ ok: true });
}));

// Forgot password flow
app.post("/api/forgot-password", wrap(async (req, res) => {
  const { email, username } = req.body;
  const user = await Users.findOne({ email: norm(email) });
  if (!user) return res.status(400).json({ error: "No account found with that email." });



  const code = Math.floor(100000 + Math.random() * 900000).toString();
  await PasswordReset.deleteMany({ email: norm(email) });
  await PasswordReset.create({ email: norm(email), code, expiresAt: Date.now() + 15 * 60 * 1000 });

  await sendEmail({
    to: user.email,
    subject: "HackHub — Password Reset Code",
    text: `Your password reset code is: ${code}\n\nThis code expires in 15 minutes.`,
    html: `<p>Your password reset code is:</p><h2 style="letter-spacing:4px">${code}</h2><p>This code expires in 15 minutes.</p>`,
  });

  res.json({ ok: true });
}));

const MAX_VERIFY_ATTEMPTS = 5;
app.post("/api/verify-code", wrap(async (req, res) => {
  const { email, code } = req.body;
  const entry = await PasswordReset.findOne({ email: norm(email) });
  if (!entry) return res.status(400).json({ error: "No active code. Please request a new one." });
  if (Date.now() > entry.expiresAt) {
    await PasswordReset.deleteOne({ _id: entry._id });
    return res.status(400).json({ error: "Code expired. Please request a new one." });
  }
  if ((entry.attempts || 0) >= MAX_VERIFY_ATTEMPTS) {
    await PasswordReset.deleteOne({ _id: entry._id });
    return res.status(429).json({ error: "Too many failed attempts. Please request a new code." });
  }
  if (entry.code !== String(code)) {
    entry.attempts = (entry.attempts || 0) + 1;
    await entry.save();
    const left = MAX_VERIFY_ATTEMPTS - entry.attempts;
    return res.status(400).json({ error: `Invalid code. ${left} attempt${left === 1 ? "" : "s"} left.` });
  }
  res.json({ ok: true });
}));

app.post("/api/reset-password", wrap(async (req, res) => {
  const { email, newPassword, code } = req.body;

  if (code) {
    const entry = await PasswordReset.findOne({ email: norm(email), code });
    if (!entry || Date.now() > entry.expiresAt) return res.status(400).json({ error: "Invalid or expired code" });
    await PasswordReset.deleteOne({ _id: entry._id });
  }

  const user = await Users.findOne({ email: norm(email) });
  if (!user) return res.status(400).json({ error: "User not found" });
  user.password = await bcrypt.hash(newPassword, 10);
  await user.save();
  res.json({ ok: true });
}));

// ---- Bootstrap (single fetch on app load) ----
const mapUser = (u) => ({
  id: String(u._id), fullName: u.name, name: u.name, username: u.username || norm(u.email).split("@")[0],
  email: u.email, role: u.role, organization: u.organization, status: u.status || "Active",
  bio: u.bio || "", experience: u.experience || "", reason: u.reason || "", cvName: u.cvName || "",
  hasCv: !!u.cvData, rejectionReason: u.rejectionReason || "",
  skills: u.skills || [], interests: u.interests || [], categories: u.categories || [],
  specializations: u.specializations || [],
  createdAt: u.createdAt ? new Date(u.createdAt).getTime() : null,
});

app.get("/api/bootstrap", wrap(async (req, res) => {
  await hourlyJobs().catch((e) => console.error("Jobs:", e.message));
  const [users, hackathons, registrations, submissions, evaluations, assignments, mentorAssignments, questions, announcements, scoringConfig, categories, teams] = await Promise.all([
    Users.find().lean(),
    Hackathon.find().lean(),
    Registration.find().lean(),
    Submission.find().lean(),
    Evaluation.find().lean(),
    Assignment.find().lean(),
    MentorAssignment.find().lean(),
    Question.find().lean(),
    Announcement.find().lean(),
    getOrCreateScoringConfig(),
    Category.find().sort({ name: 1 }).lean(),
    Team.find().lean(),
  ]);
  const cleanUsers = users.map(mapUser);
  const map = (arr) => arr.map(d => {
    const o = { ...d, id: String(d._id) };
    if (o.createdAt instanceof Date) o.createdAt = o.createdAt.getTime();
    delete o._id; delete o.__v;
    return o;
  });
  res.json({
    users: cleanUsers,
    hackathons: map(hackathons),
    registrations: map(registrations),
    submissions: map(submissions),
    evaluations: map(evaluations),
    assignments: map(assignments),
    mentorAssignments: map(mentorAssignments),
    questions: map(questions),
    announcements: map(announcements),
    scoringConfig: toClient(scoringConfig),
    categories: map(categories),
    teams: map(teams),
  });
}));

// ---- Users (admin) ----
app.get("/api/users", wrap(async (req, res) => {
  const list = await Users.find().lean();
  res.json(list.map(mapUser));
}));
app.patch("/api/users/:email/status", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const { status } = req.body;
  if (!["Active", "Blocked", "Pending", "Rejected"].includes(status)) return fail(res, 400, "Invalid status.");
  const before = await Users.findOne({ email: norm(req.params.email) }).lean();
  if (!before) return fail(res, 404, "User not found");
  await Users.updateOne({ email: before.email }, { status });
  if (before.status !== status && (status === "Blocked" || (status === "Active" && before.status === "Blocked"))) {
    const blocked = status === "Blocked";
    // Email directly: a blocked user must still hear about it.
    sendEmail({
      to: before.email,
      subject: blocked ? "HackHub — Your account has been blocked" : "HackHub — Your account is active again",
      text: `Hi ${before.name},\n\n${blocked ? "An administrator has blocked your HackHub account. Contact support if you think this is a mistake." : "An administrator has re-activated your HackHub account. You can log in again."}\n\n— HackHub`,
    }).catch((e) => console.error("Status email failed:", e.message));
  }
  res.json({ ok: true });
}));
app.patch("/api/users/:email/profile", requireAuth, wrap(async (req, res) => {
  const { name, email, username, skills, interests, specializations } = req.body;
  const target = await Users.findOne({ email: norm(req.params.email) });
  if (!target) return res.status(404).json({ error: "User not found" });
  // Only the account owner (or an admin) may change a profile.
  const actor = await loadActor(req);
  if (!actor || (actor.role !== "admin" && String(actor._id) !== String(target._id))) {
    return res.status(403).json({ error: "You can only edit your own profile." });
  }
  if (name) target.name = name;
  if (username !== undefined) target.username = username.trim();
  if (skills !== undefined) target.skills = Array.isArray(skills) ? skills : [];
  if (interests !== undefined) target.interests = Array.isArray(interests) ? interests : [];
  if (specializations !== undefined && ["judge", "mentor"].includes(target.role)) {
    const specs = cleanSpecializations(specializations);
    if (target.role === "judge" && !specs.length) return res.status(400).json({ error: "Judges need at least one area of specialization." });
    target.specializations = specs;
  }
  if (email && norm(email) !== target.email) {
    const exists = await Users.findOne({ email: norm(email) });
    if (exists) return res.status(400).json({ error: "Email already in use" });
    target.email = norm(email);
  }
  await target.save();
  res.json(mapUser(target));
}));
// Admin: change the categories an organizer is assigned to
app.put("/api/users/:email/categories", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const target = await Users.findOne({ email: norm(req.params.email) });
  if (!target) return res.status(404).json({ error: "User not found" });
  if (target.role !== "organizer") return res.status(400).json({ error: "Only organizers have categories." });
  target.categories = await cleanCategories(req.body.categories);
  await target.save();
  res.json(mapUser(target));
}));
app.delete("/api/users/:email", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const email = norm(req.params.email);
  const done = await evaluationsByJudge(email);
  if (done > 0) {
    return fail(res, 409, `This judge has already evaluated ${done} project${done === 1 ? "" : "s"} and can't be deleted — their scores are part of the results. You can block the account instead.`);
  }
  // Take a deleted participant out of their teams so seats aren't held by a ghost.
  for (const t of await Team.find({ members: email })) { try { await removeMember(t, email); } catch (e) { console.warn(e.message); } }
  await TeamInvite.updateMany({ email, status: "pending" }, { status: "cancelled" });
  // A judge/mentor who never scored: drop their assignments so no hackathon points at a deleted account.
  await Assignment.deleteMany({ judgeEmail: email });
  await MentorAssignment.deleteMany({ mentorEmail: email });
  await Users.deleteOne({ email });
  res.json({ ok: true });
}));


// Specializations: trimmed, de-duplicated (case-insensitive), at most 10, each ≤ 40 characters.
function cleanSpecializations(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : String(list || "").split(","))
    .map((s) => String(s || "").trim().replace(/\s+/g, " ").slice(0, 40))
    .filter((s) => s && !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase()))
    .slice(0, 10);
}

// ---- Rules shared by several routes ----
const fail = (res, status, error, extra = {}) => res.status(status).json({ error, ...extra });
const isEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e || "");

// Judging results are permanent: nothing a judge has already scored may be removed.
async function evaluationsByJudge(email, hackathonId = null) {
  const evs = await Evaluation.find({ judgeEmail: norm(email) }).lean();
  if (!evs.length || !hackathonId) return evs.length;
  const ids = evs.map((e) => e.submissionId).filter((id) => mongoose.isValidObjectId(id));
  return Submission.countDocuments({ _id: { $in: ids }, hackathonId: String(hackathonId) });
}
const evaluationsOfSubmission = (id) => Evaluation.countDocuments({ submissionId: String(id) });

const participantOnly = [requireAuth, requireRole("participant")];
async function loadParticipant(req, res) {
  const u = await loadActor(req);
  if (!u) { fail(res, 401, "Your account no longer exists."); return null; }
  if (u.status && u.status !== "Active") { fail(res, 403, "Your account isn't active."); return null; }
  return { ...u, email: norm(u.email) };
}
const isRegistered = (hackathonId, email) => Registration.exists({ hackathonId: String(hackathonId), participantEmail: norm(email) });
const teamOf = (hackathonId, email) => Team.findOne({ hackathonId: String(hackathonId), members: norm(email) });
const validObjectId = (id) => mongoose.isValidObjectId(id);

// Why a participant can't register for a hackathon right now (or null).
// Hard blocks come back as { message }. An overlap with another hackathon they've joined is only
// a warning ({ message, code: "overlap" }): the participant may confirm and join anyway.
const OVERLAP_WARNING = "You are already registered for another hackathon during this period. Are you sure you want to join?";
async function registrationProblem(hackathon, email, { confirmOverlap = false } = {}) {
  if (!hackathon) return { message: "Hackathon not found." };
  await archiveEndedHackathons();
  const fresh = await Hackathon.findById(hackathon._id || hackathon.id).lean();
  if (fresh?.archived) return { message: "This hackathon is archived and closed to new participants." };
  const myRegs = await Registration.find({ participantEmail: norm(email) }).lean();
  const ids = myRegs.map((r) => r.hackathonId).filter(validObjectId);
  const active = ids.length ? await Hackathon.find({ _id: { $in: ids }, archived: { $ne: true } }).lean() : [];
  if (active.length >= 2) return { message: "You can join a maximum of 2 hackathons." };
  const clash = active.find((o) => rangesOverlap(fresh.startDate, fresh.endDate, o.startDate, o.endDate));
  if (clash && !confirmOverlap) {
    return { message: `${OVERLAP_WARNING} (Overlaps with "${clash.title}", ${clash.startDate} → ${clash.endDate}.)`, code: "overlap" };
  }
  return null;
}
const sendRegistrationProblem = (res, p) => fail(res, p.code === "overlap" ? 409 : 400, p.message, p.code ? { code: p.code } : {});

// Why a team can't change right now (or null): archived hackathon or judging already under way.
async function teamLockReason(team) {
  const h = validObjectId(team.hackathonId) ? await Hackathon.findById(team.hackathonId).lean() : null;
  if (!h) return "This hackathon no longer exists.";
  if (h.archived) return "This hackathon is archived — its teams are locked.";
  const notStarted = h.startDate && h.startDate > todayStr(); // judging can't really have begun yet
  const sub = notStarted ? null : await Submission.findOne({ teamId: String(team._id) }).lean();
  if (sub && (await evaluationsOfSubmission(sub._id)) > 0) return "Judging has started for your team's project — the team is locked.";
  return null;
}

// Removes one member, handing leadership on or deleting an empty team.
async function removeMember(team, email) {
  const m = norm(email);
  const h = await Hackathon.findById(team.hackathonId).lean();
  const remaining = team.members.filter((x) => x !== m);
  const sub = await Submission.findOne({ teamId: String(team._id) }).lean();
  const notStarted = !!(h?.startDate && h.startDate > todayStr());
  if (sub && notStarted) {
    // Before the hackathon starts nothing is locked in: leaving just withdraws the team's submission
    // if the team would drop below the minimum size (or empty out).
    const min = Math.max(1, teamLimitsFor(h).min);
    if (remaining.length < min) {
      await Evaluation.deleteMany({ submissionId: String(sub._id) });
      await Submission.deleteOne({ _id: sub._id });
    }
  } else if (sub) {
    const min = Math.max(1, teamLimitsFor(h).min);
    if (remaining.length < min) {
      return { error: `This team has already submitted a project and needs at least ${min} member${min === 1 ? "" : "s"}, so this person can't leave.` };
    }
  }
  if (!remaining.length) {
    await Team.deleteOne({ _id: team._id });
    await TeamInvite.updateMany({ teamId: String(team._id), status: "pending" }, { status: "cancelled" });
    return { ok: true, disbanded: true };
  }
  team.members = remaining;
  if (team.leaderEmail === m) team.leaderEmail = remaining[0];
  await team.save();
  return { ok: true };
}
const voidInvites = (email, hackathonId) =>
  TeamInvite.updateMany({ email: norm(email), hackathonId: String(hackathonId), status: "pending" }, { status: "cancelled" });

// ---- Hackathons ----
app.get("/api/hackathons", wrap(async (req, res) => {
  await archiveEndedHackathons();
  const list = await Hackathon.find().lean();
  res.json(list.map(toClient));
}));
app.post("/api/hackathons", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  const cats = await resolveHackathonCategories(actor, req.body.category, req.body.categories);
  if (cats.error) return res.status(cats.status || 400).json({ error: cats.error });
  const category = cats.primary;
  const {
    archived, archivedAt, archivedReason, archivedBy, minTeamSize: _a, maxTeamSize: _b,
    closed: _c, closedAt: _d, closedBy: _e, closingNotifiedAt: _f, categories: _g, ...rest
  } = req.body;
  const others = await Hackathon.find({ archived: { $ne: true } }).lean();
  const errors = validateHackathon({ ...rest, category, categories: cats.categories }, { others });
  if (errors.length) return fail(res, 400, errors.join(" "), { errors });
  const limits = parseTeamSize(rest.teamSize);
  const h = await Hackathon.create({ ...rest, category, categories: cats.categories, minTeamSize: limits.min, maxTeamSize: limits.max, organizerEmail: actor.email });
  // Let the admins know (the creator excluded).
  for (const a of await adminUsers()) {
    if (norm(a.email) === norm(actor.email)) continue;
    notify(a, { key: `created-${h._id}`, type: "hackathon", title: "New hackathon created 🏆",
      message: `${actor.name} created "${h.title}" (${h.startDate} → ${h.endDate}, closes ${h.closingDate}).`,
      link: `/hackathon-details/${h._id}`, email: { subject: `HackHub — New hackathon: ${h.title}` } });
  }
  res.json(toClient(h));
}));
app.put("/api/hackathons/:id", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  if (!(await canManageHackathon(actor, req.params.id))) {
    return res.status(403).json({ error: "You can only manage hackathons in your assigned categories." });
  }
  const patch = { ...req.body };
  delete patch.minTeamSize; delete patch.maxTeamSize;
  delete patch.organizerEmail;
  delete patch.archivedReason;
  delete patch.archivedBy;
  ["closed", "closedAt", "closedBy", "closingNotifiedAt"].forEach((k) => delete patch[k]);
  const current = await Hackathon.findById(req.params.id).lean();
  if (!current) return fail(res, 404, "Hackathon not found.");
  // A closed hackathon is final: its certificates have been issued.
  if (current.closed) return fail(res, 409, "This hackathon has been closed and its certificates issued, so it can no longer be changed.");
  if (patch.category !== undefined || patch.categories !== undefined) {
    const cats = await resolveHackathonCategories(actor, patch.category ?? current.category,
      patch.categories ?? hackathonCategories(current));
    if (cats.error) return res.status(cats.status || 403).json({ error: cats.status ? "You can't move a hackathon into a category you don't manage." : cats.error });
    patch.category = cats.primary;
    patch.categories = cats.categories;
  }
  // Moving the closing date means the admins should be told again when the new date arrives.
  if (patch.closingDate !== undefined && patch.closingDate !== current.closingDate) patch.closingNotifiedAt = null;
  // Validate dates / times / team size / clashes whenever the event's details are being changed.
  const CONTENT_KEYS = ["title", "startDate", "endDate", "location", "duration", "teamSize", "submissionDeadline", "timeline", "closingDate"];
  if (CONTENT_KEYS.some((k) => k in patch)) {
    const existing = await Hackathon.findById(req.params.id).lean();
    if (!existing) return fail(res, 404, "Hackathon not found.");
    const others = await Hackathon.find({ _id: { $ne: req.params.id }, archived: { $ne: true } }).lean();
    const errors = validateHackathon({ ...existing, ...patch }, { existing, others });
    if (errors.length) return fail(res, 400, errors.join(" "), { errors });
    if ("teamSize" in patch && patch.teamSize !== existing.teamSize) {
      const limits = parseTeamSize(patch.teamSize);
      const biggest = await Team.find({ hackathonId: req.params.id }).lean();
      const over = biggest.find((t) => t.members.length > limits.max);
      if (over) return fail(res, 400, `Team "${over.name}" already has ${over.members.length} members, so the maximum can't drop to ${limits.max}.`);
      patch.minTeamSize = limits.min; patch.maxTeamSize = limits.max;
    }
  }
  // Archive handling: manual archive/unarchive, or moving the end date into the future re-opens it.
  const reopen = () => { patch.archived = false; patch.archivedAt = null; patch.archivedReason = ""; patch.archivedBy = ""; };
  if (patch.archived === true) { patch.archivedAt = new Date(); patch.archivedReason = "manual"; patch.archivedBy = actor.email; }
  else if (patch.archived === false) reopen();
  else if (patch.endDate && patch.endDate >= todayStr()) reopen();
  if (patch.archived === false) {
    const cur = await Hackathon.findById(req.params.id).lean();
    const end = patch.endDate !== undefined ? patch.endDate : cur?.endDate;
    if (end && end < todayStr()) {
      return res.status(400).json({ error: "This hackathon has already ended. Extend its end date to re-open it." });
    }
    // Re-opening puts it back on the calendar, so it must not run at the same time as another active hackathon.
    if (cur) {
      const active = await Hackathon.find({ _id: { $ne: req.params.id }, archived: { $ne: true } }).lean();
      const clash = validateHackathon({ ...cur, ...patch }, { existing: cur, others: active }).filter((m) => /^Clashes with|already exists/.test(m));
      if (clash.length) return fail(res, 400, `Can't restore this hackathon. ${clash.join(" ")}`, { errors: clash });
    }
  }
  const h = await Hackathon.findByIdAndUpdate(req.params.id, patch, { new: true });
  // Tell registered participants when the schedule they signed up for changes.
  const SCHEDULE = ["startDate", "endDate", "submissionDeadline", "location"];
  const changedKeys = SCHEDULE.filter((k) => k in patch && (patch[k] || "") !== (current[k] || ""));
  if (changedKeys.length && !h.archived) {
    const summary = `${h.startDate} → ${h.endDate} at ${h.location}` + (h.submissionDeadline ? `; submissions due ${h.submissionDeadline}` : "");
    notifyEmails(await registeredEmails(h._id), {
      key: `schedule-${h._id}-${Date.now()}`, type: "hackathon", title: "Hackathon schedule updated 📅",
      message: `"${h.title}" has changed: ${summary}.`, link: `/hackathon-details/${h._id}`,
      email: { subject: `HackHub — "${h.title}" schedule updated` },
    });
  }
  res.json(toClient(h));
}));
// "Deleting" a hackathon never destroys it: it is moved to the archive (reason
// "deleted") with all its registrations, submissions, scores and discussion
// intact, and can be restored from Manage Hackathons.
app.delete("/api/hackathons/:id", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Hackathon not found." });
  if (!(await canManageHackathon(actor, req.params.id))) {
    return res.status(403).json({ error: "You can only manage hackathons in your assigned categories." });
  }
  if (await Hackathon.exists({ _id: req.params.id, closed: true })) {
    return fail(res, 409, "This hackathon has been closed and its certificates issued, so it can't be deleted.");
  }
  const h = await Hackathon.findByIdAndUpdate(
    req.params.id,
    { $set: { archived: true, archivedAt: new Date(), archivedReason: "deleted", archivedBy: actor.email } },
    { new: true }
  );
  if (!h) return res.status(404).json({ error: "Hackathon not found." });
  res.json({ ok: true, archived: true, hackathon: toClient(h) });
}));

// ---- Categories ----
// Anyone can read the list (the sign-up form needs it before login); only admins change it.
app.get("/api/categories", wrap(async (req, res) => {
  const list = await Category.find().sort({ name: 1 }).lean();
  res.json(list.map(toClient));
}));
app.post("/api/categories", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const name = cleanCategoryName(req.body.name);
  if (name.length < 2 || name.length > 40) return res.status(400).json({ error: "Category name must be 2–40 characters." });
  if (await Category.findOne({ key: categoryKey(name) })) return res.status(400).json({ error: `"${name}" already exists.` });
  const actor = await loadActor(req);
  const c = await Category.create({ name, key: categoryKey(name), createdBy: actor?.email || "admin" });
  res.json(toClient(c));
}));
// Renaming cascades to hackathons, announcements and organizers' assigned categories.
app.put("/api/categories/:id", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(404).json({ error: "Category not found." });
  const cat = await Category.findById(req.params.id);
  if (!cat) return res.status(404).json({ error: "Category not found." });
  const name = cleanCategoryName(req.body.name);
  if (name.length < 2 || name.length > 40) return res.status(400).json({ error: "Category name must be 2–40 characters." });
  const key = categoryKey(name);
  const clash = await Category.findOne({ key, _id: { $ne: cat._id } });
  if (clash) return res.status(400).json({ error: `"${clash.name}" already exists.` });
  const oldName = cat.name;
  cat.name = name; cat.key = key;
  await cat.save();
  if (oldName !== name) {
    await Hackathon.updateMany({ category: oldName }, { $set: { category: name } });
    await Hackathon.updateMany({ categories: oldName }, { $set: { "categories.$": name } });
    await Announcement.updateMany({ category: oldName }, { $set: { category: name } });
    const organizers = await Users.find({ categories: oldName });
    for (const u of organizers) {
      u.categories = [...new Set(u.categories.map((c) => (c === oldName ? name : c)))];
      await u.save();
    }
  }
  res.json(toClient(cat));
}));
// A category that hackathons still use (active or archived) can't be deleted.
app.delete("/api/categories/:id", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.json({ ok: true });
  const cat = await Category.findById(req.params.id);
  if (!cat) return res.json({ ok: true });
  const inUse = await Hackathon.countDocuments({ $or: [{ category: cat.name }, { categories: cat.name }] });
  if (inUse) {
    return res.status(400).json({
      error: `${inUse} hackathon${inUse === 1 ? "" : "s"} (including archived) still use "${cat.name}". Rename the category instead, or move those hackathons first.`,
    });
  }
  const organizers = await Users.find({ categories: cat.name });
  for (const u of organizers) {
    u.categories = u.categories.filter((c) => c !== cat.name);
    await u.save();
  }
  await cat.deleteOne();
  res.json({ ok: true });
}));

// ---- Announcements ----
// Anyone can read announcements (participants need to see them); only
// organizers/admins can publish or remove one.
app.get("/api/announcements", wrap(async (req, res) => {
  const filter = req.query.hackathonId ? { hackathonId: req.query.hackathonId } : {};
  const list = await Announcement.find(filter).sort({ createdAt: -1 }).lean();
  res.json(list.map(toClient));
}));
// Validates the optional "advertisement" link on an announcement: either another
// hackathon on HackHub, or an external http(s) URL — never both, never javascript: etc.
async function cleanAdLink(body) {
  const linkedId = (body.linkedHackathonId || "").toString().trim();
  let url = (body.linkUrl || "").toString().trim();
  const empty = { linkedHackathonId: "", linkUrl: "", linkLabel: "" };
  if (!linkedId && !url) return { link: empty };
  if (linkedId && url) return { error: "Choose either a HackHub hackathon or an external link, not both." };
  const linkLabel = (body.linkLabel || "").toString().trim().slice(0, 40);
  if (linkedId) {
    const target = mongoose.isValidObjectId(linkedId) ? await Hackathon.findById(linkedId).lean() : null;
    if (!target) return { error: "The hackathon you're linking to was not found." };
    if (target.archived) return { error: "You can't promote an archived hackathon." };
    return { link: { linkedHackathonId: String(target._id), linkUrl: "", linkLabel } };
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(url)) url = "https://" + url;
  let parsed;
  try { parsed = new URL(url); } catch { return { error: "Enter a valid link, e.g. https://example.com" }; }
  if (!["http:", "https:"].includes(parsed.protocol)) return { error: "Links must start with http:// or https://" };
  return { link: { linkedHackathonId: "", linkUrl: parsed.toString(), linkLabel } };
}

app.post("/api/announcements", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const { hackathonId, category, title, message } = req.body;
  if ((!hackathonId && !category) || !title?.trim() || !message?.trim()) {
    return res.status(400).json({ error: "A hackathon (or category), a title, and a message are required." });
  }
  if (title.trim().length > 120) return res.status(400).json({ error: "Title is too long (max 120 characters)." });
  if (message.trim().length > 1000) return res.status(400).json({ error: "Message is too long (max 1000 characters)." });
  const { link, error: linkError } = await cleanAdLink(req.body);
  if (linkError) return res.status(400).json({ error: linkError });
  const actor = await loadActor(req);
  const base = { title: title.trim(), message: message.trim(), organizerEmail: actor.email, ...link };

  // Announce to every active hackathon in a category at once.
  if (!hackathonId && category) {
    const cat = await resolveCategory(category);
    if (!cat) return res.status(400).json({ error: "Unknown category." });
    if (!canManageCategory(actor, cat)) {
      return res.status(403).json({ error: "You are not assigned to this category." });
    }
    await archiveEndedHackathons();
    // Don't show an ad for a hackathon on that hackathon's own page.
    const targets = (await Hackathon.find({ $or: [{ category: cat }, { categories: cat }], archived: { $ne: true } }).lean())
      .filter((h) => String(h._id) !== link.linkedHackathonId);
    if (!targets.length) return res.status(400).json({ error: `No active hackathons in "${cat}" to show this on.` });
    const created = await Announcement.insertMany(targets.map((h) => ({ ...base, hackathonId: String(h._id), category: cat })));
    for (const h of targets) announceToParticipants(h, base);
    return res.json({ created: created.map(toClient) });
  }

  // Announce to a single hackathon.
  const h = mongoose.isValidObjectId(hackathonId) ? await Hackathon.findById(hackathonId).lean() : null;
  if (!h) return res.status(404).json({ error: "Hackathon not found." });
  if (!canManageCategory(actor, h.category)) {
    return res.status(403).json({ error: "You can only announce for hackathons in your assigned categories." });
  }
  if (h.archived) return res.status(400).json({ error: "This hackathon is archived." });
  if (link.linkedHackathonId && link.linkedHackathonId === String(h._id)) {
    return res.status(400).json({ error: "A hackathon can't advertise itself — pick a different hackathon to link to." });
  }
  const a = await Announcement.create({ ...base, hackathonId: String(h._id), category: h.category });
  announceToParticipants(h, base);
  res.json(toClient(a));
}));
// Announcements reach everyone registered for the hackathon (bell + email).
async function announceToParticipants(h, a) {
  notifyEmails(await registeredEmails(h._id), {
    key: `ann-${h._id}-${Date.now()}`, type: "hackathon", title: `📢 ${a.title}`,
    message: `${h.title}: ${a.message}`, link: `/hackathon-details/${h._id}`,
    email: { subject: `HackHub — ${h.title}: ${a.title}` },
  });
}
app.delete("/api/announcements/:id", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const a = await Announcement.findById(req.params.id);
  if (!a) return res.json({ ok: true });
  const actor = await loadActor(req);
  if (!(await canManageHackathon(actor, a.hackathonId))) {
    return res.status(403).json({ error: "You can only manage announcements in your assigned categories." });
  }
  await a.deleteOne();
  res.json({ ok: true });
}));

// ---- Scoring Config (shared rubric, single document) ----
const DEFAULT_CRITERIA = [
  { id: "innovation", name: "Innovation", weight: 5, description: "Originality and creativity of the idea." },
  { id: "design", name: "Design", weight: 5, description: "UI / UX quality and visual appeal." },
  { id: "functionality", name: "Functionality", weight: 5, description: "How well the project works." },
];
async function getOrCreateScoringConfig() {
  let doc = await ScoringConfig.findOne();
  if (!doc) doc = await ScoringConfig.create({ criteria: DEFAULT_CRITERIA, updatedBy: "system" });
  return doc;
}
// Anyone (including judges scoring submissions) can read the rubric;
// only organizers/admins can change it, so every judge uses the same one.
app.get("/api/scoring-config", wrap(async (req, res) => {
  const doc = await getOrCreateScoringConfig();
  res.json(toClient(doc));
}));
app.put("/api/scoring-config", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const { criteria } = req.body;
  if (!Array.isArray(criteria) || !criteria.length) {
    return res.status(400).json({ error: "At least one criterion is required." });
  }
  const cleaned = criteria
    .map((c) => ({
      id: (c.id || c.name || "").toString().trim() || `c${Date.now()}${Math.random().toString(36).slice(2, 6)}`,
      name: (c.name || "").toString().trim(),
      weight: Math.max(1, Math.min(10, Number(c.weight) || 1)),
      description: (c.description || "").toString().trim(),
    }))
    .filter((c) => c.name);
  if (!cleaned.length) return res.status(400).json({ error: "At least one named criterion is required." });
  let doc = await ScoringConfig.findOne();
  if (!doc) doc = new ScoringConfig();
  doc.criteria = cleaned;
  doc.updatedBy = req.user.email || "system";
  await doc.save();
  res.json(toClient(doc));
}));

// ---- Discussion Board ----
// Open, multi-party threads per hackathon (unlike Mentor Q&A, anyone who
// posts can reply to anyone else — participants, mentors, organizers).
app.get("/api/discussion", wrap(async (req, res) => {
  const filter = req.query.hackathonId ? { hackathonId: req.query.hackathonId } : {};
  const list = await DiscussionPost.find(filter).sort({ createdAt: 1 }).lean();
  res.json(list.map(toClient));
}));
app.post("/api/discussion", requireAuth, wrap(async (req, res) => {
  const { hackathonId, parentId, message, authorName } = req.body;
  if (!hackathonId || !message?.trim()) {
    return res.status(400).json({ error: "hackathonId and message are required." });
  }
  const post = await DiscussionPost.create({
    hackathonId,
    parentId: parentId || null,
    message: message.trim(),
    authorEmail: req.user.email,
    authorName: authorName || req.user.email,
    authorRole: req.user.role,
  });
  res.json(toClient(post));
}));
app.delete("/api/discussion/:id", requireAuth, wrap(async (req, res) => {
  const post = await DiscussionPost.findById(req.params.id);
  if (!post) return res.status(404).json({ error: "Post not found." });
  const isOwner = post.authorEmail === req.user.email;
  const isModerator = ["organizer", "admin"].includes(req.user.role);
  if (!isOwner && !isModerator) return res.status(403).json({ error: "You can only delete your own posts." });
  await DiscussionPost.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
}));

// ---- Event Feedback ----
// One rating + comment per participant per hackathon; resubmitting updates
// their existing entry rather than creating a duplicate.
app.get("/api/feedback", wrap(async (req, res) => {
  const filter = req.query.hackathonId ? { hackathonId: req.query.hackathonId } : {};
  const list = await EventFeedback.find(filter).sort({ createdAt: -1 }).lean();
  res.json(list.map(toClient));
}));
app.post("/api/feedback", requireAuth, requireRole("participant"), wrap(async (req, res) => {
  const { hackathonId, rating, comment, participantName } = req.body;
  const r = Number(rating);
  if (!hackathonId || !r || r < 1 || r > 5) {
    return res.status(400).json({ error: "hackathonId and a rating from 1–5 are required." });
  }
  const trimmedComment = (comment || "").trim();
  const sentiment = await classifySentiment(trimmedComment);
  const doc = await EventFeedback.findOneAndUpdate(
    { hackathonId, participantEmail: req.user.email },
    { rating: r, comment: trimmedComment, participantName: participantName || req.user.email, sentiment },
    { new: true, upsert: true }
  );
  res.json(toClient(doc));
}));
app.delete("/api/feedback/:id", requireAuth, wrap(async (req, res) => {
  const fb = await EventFeedback.findById(req.params.id);
  if (!fb) return res.status(404).json({ error: "Feedback not found." });
  const isOwner = fb.participantEmail === req.user.email;
  const isModerator = ["organizer", "admin"].includes(req.user.role);
  if (!isOwner && !isModerator) return res.status(403).json({ error: "You can only delete your own feedback." });
  await EventFeedback.findByIdAndDelete(req.params.id);
  res.json({ ok: true });
}));

// ---- Registrations ----
app.get("/api/registrations", wrap(async (req, res) => {
  res.json((await Registration.find().lean()).map(toClient));
}));
app.post("/api/registrations", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const { hackathonId } = req.body;
  if (!validObjectId(hackathonId)) return fail(res, 404, "Hackathon not found.");
  const exists = await Registration.findOne({ hackathonId, participantEmail: me.email });
  if (exists) return res.json(toClient(exists));
  const target = await Hackathon.findById(hackathonId).lean();
  const problem = await registrationProblem(target, me.email, { confirmOverlap: req.body.confirmOverlap === true });
  if (problem) return sendRegistrationProblem(res, problem);
  const r = await Registration.create({ hackathonId, participantEmail: me.email });
  notify(me, { key: `joined-${hackathonId}`, type: "hackathon", title: "You're registered ✅",
    message: `You joined "${target.title}" (${target.startDate} → ${target.endDate}, ${target.location}).` +
      (target.submissionDeadline ? ` Projects are due by ${target.submissionDeadline}.` : ""),
    link: `/hackathon-details/${hackathonId}`, email: { subject: `HackHub — You're registered for ${target.title}` } });
  res.json(toClient(r));
}));
// Leaving a hackathon also takes you out of your team (leadership passes on).
app.delete("/api/registrations", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const { hackathonId } = req.body;
  const team = await teamOf(hackathonId, me.email);
  if (team) {
    const lock = await teamLockReason(team);
    if (lock) return fail(res, 409, lock);
    const out = await removeMember(team, me.email);
    if (out.error) return fail(res, 409, out.error);
  }
  await voidInvites(me.email, hackathonId);
  await Registration.deleteOne({ hackathonId, participantEmail: me.email });
  res.json({ ok: true });
}));

// ---- Teams ----
const cleanTeamName = (s) => (s || "").toString().trim().replace(/\s+/g, " ");
app.get("/api/teams", wrap(async (req, res) => {
  const q = req.query.hackathonId ? { hackathonId: String(req.query.hackathonId) } : {};
  res.json((await Team.find(q).lean()).map(toClient));
}));
app.post("/api/teams", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const { hackathonId } = req.body;
  const name = cleanTeamName(req.body.name);
  if (name.length < 2 || name.length > 40) return fail(res, 400, "Team name must be 2–40 characters.");
  const h = validObjectId(hackathonId) ? await Hackathon.findById(hackathonId).lean() : null;
  if (!h) return fail(res, 404, "Hackathon not found.");
  if (h.archived) return fail(res, 400, "This hackathon is archived — teams can no longer be created.");
  if (!(await isRegistered(hackathonId, me.email))) return fail(res, 403, "Join the hackathon before creating a team.");
  if (await teamOf(hackathonId, me.email)) return fail(res, 400, "You're already on a team in this hackathon. Leave it first.");
  try {
    const t = await Team.create({ hackathonId, name, nameKey: name.toLowerCase(), leaderEmail: me.email, members: [me.email], isOpen: req.body.isOpen !== false });
    await voidInvites(me.email, hackathonId);
    res.json(toClient(t));
  } catch (e) {
    if (e.code === 11000) return fail(res, 400, `A team called "${name}" already exists in this hackathon.`);
    throw e;
  }
}));
app.patch("/api/teams/:id", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team) return fail(res, 404, "Team not found.");
  if (team.leaderEmail !== me.email) return fail(res, 403, "Only the team leader can change the team.");
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  if (req.body.name !== undefined) {
    const name = cleanTeamName(req.body.name);
    if (name.length < 2 || name.length > 40) return fail(res, 400, "Team name must be 2–40 characters.");
    team.name = name; team.nameKey = name.toLowerCase();
  }
  if (req.body.isOpen !== undefined) team.isOpen = !!req.body.isOpen;
  try { await team.save(); } catch (e) {
    if (e.code === 11000) return fail(res, 400, `A team called "${team.name}" already exists in this hackathon.`);
    throw e;
  }
  res.json(toClient(team));
}));
// Disband: only the leader, and only while no project has been submitted.
app.delete("/api/teams/:id", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team) return fail(res, 404, "Team not found.");
  if (team.leaderEmail !== me.email) return fail(res, 403, "Only the team leader can disband the team.");
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  if (await Submission.exists({ teamId: String(team._id) })) return fail(res, 409, "This team has submitted a project, so it can't be disbanded.");
  await Team.deleteOne({ _id: team._id });
  await TeamInvite.updateMany({ teamId: String(team._id), status: "pending" }, { status: "cancelled" });
  res.json({ ok: true });
}));
// Join an open team directly. The size check is atomic, so two people can't both take the last seat.
app.post("/api/teams/:id/join", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team) return fail(res, 404, "Team not found.");
  if (!team.isOpen) return fail(res, 403, "This team is invite-only. Ask the leader to invite you by email.");
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  if (!(await isRegistered(team.hackathonId, me.email))) return fail(res, 403, "Join the hackathon before joining a team.");
  if (await teamOf(team.hackathonId, me.email)) return fail(res, 400, "You're already on a team in this hackathon.");
  const h = await Hackathon.findById(team.hackathonId).lean();
  const { max } = teamLimitsFor(h);
  const updated = await Team.findOneAndUpdate(
    { _id: team._id, members: { $ne: me.email }, $expr: { $lt: [{ $size: "$members" }, max] } },
    { $addToSet: { members: me.email } }, { new: true });
  if (!updated) return fail(res, 400, `This team is full (${max} members maximum).`);
  await voidInvites(me.email, team.hackathonId);
  res.json(toClient(updated));
}));
app.post("/api/teams/:id/leave", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team || !team.members.includes(me.email)) return fail(res, 404, "You're not on that team.");
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  const out = await removeMember(team, me.email);
  if (out.error) return fail(res, 409, out.error);
  res.json({ ok: true, disbanded: !!out.disbanded });
}));
app.delete("/api/teams/:id/members/:email", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team) return fail(res, 404, "Team not found.");
  if (team.leaderEmail !== me.email) return fail(res, 403, "Only the team leader can remove members.");
  const target = norm(req.params.email);
  if (target === me.email) return fail(res, 400, "Use “Leave team” to remove yourself.");
  if (!team.members.includes(target)) return fail(res, 404, "That person isn't on this team.");
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  const out = await removeMember(team, target);
  if (out.error) return fail(res, 409, out.error);
  res.json(toClient(team));
}));

// ---- Team management by organizers / admins ----
// Admins manage every team; organizers manage teams in hackathons of their categories.
// The same locks apply as for participants (archived hackathon, judging under way).
async function loadManagedTeam(req, res) {
  const actor = await loadActor(req);
  if (!actor) { fail(res, 401, "Your account no longer exists."); return null; }
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team) { fail(res, 404, "Team not found."); return null; }
  if (!(await canManageHackathon(actor, team.hackathonId))) { fail(res, 403, "You can only manage teams in hackathons of your assigned categories."); return null; }
  const lock = await teamLockReason(team);
  if (lock) { fail(res, 409, lock); return null; }
  return team;
}
const managerOnly = [requireAuth, requireRole("organizer", "admin")];
// Rename, open/close, or hand leadership to another member.
app.patch("/api/manage/teams/:id", ...managerOnly, wrap(async (req, res) => {
  const team = await loadManagedTeam(req, res); if (!team) return;
  if (req.body.name !== undefined) {
    const name = cleanTeamName(req.body.name);
    if (name.length < 2 || name.length > 40) return fail(res, 400, "Team name must be 2–40 characters.");
    team.name = name; team.nameKey = name.toLowerCase();
  }
  if (req.body.isOpen !== undefined) team.isOpen = !!req.body.isOpen;
  if (req.body.leaderEmail !== undefined) {
    const next = norm(req.body.leaderEmail);
    if (!team.members.includes(next)) return fail(res, 400, "The new leader must already be a member of the team.");
    team.leaderEmail = next;
  }
  try { await team.save(); } catch (e) {
    if (e.code === 11000) return fail(res, 400, `A team called "${team.name}" already exists in this hackathon.`);
    throw e;
  }
  res.json(toClient(team));
}));
// Put a registered participant on a team (respecting the hackathon's team-size limit).
app.post("/api/manage/teams/:id/members", ...managerOnly, wrap(async (req, res) => {
  const team = await loadManagedTeam(req, res); if (!team) return;
  const email = norm(req.body.email);
  if (!isEmail(email)) return fail(res, 400, "Enter a valid email address.");
  if (!(await isRegistered(team.hackathonId, email))) return fail(res, 400, "That participant hasn't joined this hackathon.");
  if (await teamOf(team.hackathonId, email)) return fail(res, 400, "They're already on a team in this hackathon.");
  const h = await Hackathon.findById(team.hackathonId).lean();
  const { max } = teamLimitsFor(h);
  const updated = await Team.findOneAndUpdate(
    { _id: team._id, members: { $ne: email }, $expr: { $lt: [{ $size: "$members" }, max] } },
    { $addToSet: { members: email } }, { new: true });
  if (!updated) return fail(res, 400, `This team is full (${max} members maximum).`);
  await voidInvites(email, team.hackathonId);
  res.json(toClient(updated));
}));
app.delete("/api/manage/teams/:id/members/:email", ...managerOnly, wrap(async (req, res) => {
  const team = await loadManagedTeam(req, res); if (!team) return;
  const target = norm(req.params.email);
  if (!team.members.includes(target)) return fail(res, 404, "That person isn't on this team.");
  const out = await removeMember(team, target);
  if (out.error) return fail(res, 409, out.error);
  res.json({ ok: true, disbanded: !!out.disbanded, team: out.disbanded ? null : toClient(team) });
}));
app.delete("/api/manage/teams/:id", ...managerOnly, wrap(async (req, res) => {
  const team = await loadManagedTeam(req, res); if (!team) return;
  if (await Submission.exists({ teamId: String(team._id) })) return fail(res, 409, "This team has submitted a project, so it can't be disbanded. Remove members instead.");
  await Team.deleteOne({ _id: team._id });
  await TeamInvite.updateMany({ teamId: String(team._id), status: "pending" }, { status: "cancelled" });
  res.json({ ok: true });
}));

// ---- Team invites (by email) ----
// Returns the invites addressed to me, plus the pending ones for teams I lead.
app.get("/api/team-invites", requireAuth, wrap(async (req, res) => {
  const me = await loadActor(req);
  if (!me) return res.json([]);
  const email = norm(me.email);
  const led = (await Team.find({ leaderEmail: email }).lean()).map((t) => String(t._id));
  const rows = await TeamInvite.find({ status: "pending", $or: [{ email }, { teamId: { $in: led } }] }).lean();
  res.json(rows.map(toClient));
}));
app.post("/api/teams/:id/invite", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const team = validObjectId(req.params.id) ? await Team.findById(req.params.id) : null;
  if (!team) return fail(res, 404, "Team not found.");
  if (team.leaderEmail !== me.email) return fail(res, 403, "Only the team leader can invite people.");
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  const email = norm(req.body.email);
  if (!isEmail(email)) return fail(res, 400, "Enter a valid email address.");
  if (email === me.email) return fail(res, 400, "You're already on this team.");
  const invitee = await Users.findOne({ email }).lean();
  if (!invitee || invitee.role !== "participant") return fail(res, 404, "No participant account uses that email. Ask them to sign up as a participant first.");
  if (invitee.status && invitee.status !== "Active") return fail(res, 400, "That account isn't active.");
  if (team.members.includes(email)) return fail(res, 400, "They're already on your team.");
  const theirTeam = await teamOf(team.hackathonId, email);
  if (theirTeam) return fail(res, 400, "They're already on a team in this hackathon.");
  const h = await Hackathon.findById(team.hackathonId).lean();
  const { max } = teamLimitsFor(h);
  const pending = await TeamInvite.find({ teamId: String(team._id), status: "pending" }).lean();
  if (pending.some((i) => i.email === email)) return fail(res, 400, "You've already invited them — waiting for a reply.");
  if (team.members.length + pending.length >= max) {
    return fail(res, 400, `Your team has ${team.members.length} member${team.members.length === 1 ? "" : "s"} and ${pending.length} pending invite${pending.length === 1 ? "" : "s"}; the limit is ${max}.`);
  }
  const inv = await TeamInvite.create({ teamId: String(team._id), hackathonId: team.hackathonId, email, invitedBy: me.email });
  if (process.env.NODE_ENV !== "test") {
    sendEmail({
      to: email,
      subject: `You're invited to join team "${team.name}" on HackHub`,
      text: `${me.name} invited you to join the team "${team.name}" for "${h?.title}". Log in to HackHub, open the hackathon page and accept the invite. Accepting also registers you for the hackathon if you haven't joined yet.`,
    }).catch((e) => console.warn("Invite email failed:", e.message));
  }
  res.json(toClient(inv));
}));
app.delete("/api/team-invites/:id", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const inv = validObjectId(req.params.id) ? await TeamInvite.findById(req.params.id) : null;
  if (!inv || inv.status !== "pending") return fail(res, 404, "Invite not found.");
  const team = await Team.findById(inv.teamId);
  if (!team || team.leaderEmail !== me.email) return fail(res, 403, "Only the team leader can cancel an invite.");
  inv.status = "cancelled"; await inv.save();
  res.json({ ok: true });
}));
app.post("/api/team-invites/:id/decline", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const inv = validObjectId(req.params.id) ? await TeamInvite.findById(req.params.id) : null;
  if (!inv || inv.status !== "pending" || inv.email !== me.email) return fail(res, 404, "Invite not found.");
  inv.status = "declined"; await inv.save();
  res.json({ ok: true });
}));
app.post("/api/team-invites/:id/accept", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const inv = validObjectId(req.params.id) ? await TeamInvite.findById(req.params.id) : null;
  if (!inv || inv.status !== "pending" || inv.email !== me.email) return fail(res, 404, "Invite not found or no longer valid.");
  const team = validObjectId(inv.teamId) ? await Team.findById(inv.teamId) : null;
  if (!team) { inv.status = "cancelled"; await inv.save(); return fail(res, 404, "That team no longer exists."); }
  const lock = await teamLockReason(team); if (lock) return fail(res, 409, lock);
  if (await teamOf(team.hackathonId, me.email)) return fail(res, 400, "You're already on a team in this hackathon. Leave it before accepting.");
  const h = await Hackathon.findById(team.hackathonId).lean();
  const { max } = teamLimitsFor(h);
  // Accepting registers you for the hackathon too (subject to the usual limits).
  let justRegistered = null;
  if (!(await isRegistered(team.hackathonId, me.email))) {
    const problem = await registrationProblem(h, me.email, { confirmOverlap: req.body?.confirmOverlap === true });
    if (problem) return sendRegistrationProblem(res, problem);
    justRegistered = await Registration.create({ hackathonId: team.hackathonId, participantEmail: me.email });
  }
  const updated = await Team.findOneAndUpdate(
    { _id: team._id, members: { $ne: me.email }, $expr: { $lt: [{ $size: "$members" }, max] } },
    { $addToSet: { members: me.email } }, { new: true });
  if (!updated) {
    if (justRegistered) await Registration.deleteOne({ _id: justRegistered._id });
    return fail(res, 400, `This team is full (${max} members maximum).`);
  }
  inv.status = "accepted"; await inv.save();
  await voidInvites(me.email, team.hackathonId);
  res.json({ team: toClient(updated), registered: !!justRegistered });
}));

// ---- Submissions ----
app.get("/api/submissions", wrap(async (req, res) => {
  res.json((await Submission.find().lean()).map(toClient));
}));
const isHttpUrl = (v) => !v || /^https?:\/\/.+/i.test(String(v).trim());
const SUBMISSION_FIELDS = ["hackathonId", "projectTitle", "description", "category", "fileName", "fileData", "link", "githubLink", "demoLink"];
async function teamMemberNames(team) {
  const users = await Users.find({ email: { $in: team.members } }).lean();
  return team.members.map((e) => users.find((u) => norm(u.email) === e)?.name || e).join(", ");
}
// Everything that must hold for a team/participant to submit or change a project (or null).
async function submissionProblem(h, me) {
  if (!h) return "Hackathon not found.";
  if (h.archived) return "This hackathon is archived; submissions are closed.";
  if (!(await isRegistered(h._id, me.email))) return "Join the hackathon before submitting a project.";
  const cutoff = h.submissionDeadline || h.endDate;
  if (deadlinePassed(cutoff)) return `The submission deadline (${cutoff}) has passed.`;
  const limits = teamLimitsFor(h);
  const team = await teamOf(h._id, me.email);
  if (team) return teamSizeProblem(team.members.length, limits);
  if (limits.min > 1) return `This hackathon needs teams of ${limits.min}–${limits.max}. Create or join a team before submitting.`;
  return null;
}
app.get("/api/submissions", wrap(async (req, res) => {
  res.json((await Submission.find().lean()).map(toClient));
}));
app.post("/api/submissions", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const h = validObjectId(req.body.hackathonId) ? await Hackathon.findById(req.body.hackathonId).lean() : null;
  const problem = await submissionProblem(h, me);
  if (problem) return fail(res, 400, problem);
  const body = {};
  SUBMISSION_FIELDS.forEach((k) => { if (req.body[k] !== undefined) body[k] = req.body[k]; });
  if (!String(body.projectTitle || "").trim() || !String(body.description || "").trim()) return fail(res, 400, "Title and description are required.");
  if (!isHttpUrl(body.githubLink) || !isHttpUrl(body.demoLink)) return fail(res, 400, "Links must start with http:// or https://");
  const fileProblem = validateFileUpload(body.fileName, body.fileData);
  if (fileProblem) return fail(res, 400, fileProblem);
  const team = await teamOf(h._id, me.email);
  const already = team
    ? await Submission.findOne({ teamId: String(team._id) })
    : await Submission.findOne({ hackathonId: String(h._id), participantEmail: me.email });
  if (already) return fail(res, 409, "Your team has already submitted a project — edit that one instead.");
  const s = await Submission.create({
    ...body, hackathonId: String(h._id), participantEmail: me.email, status: "Submitted",
    teamId: team ? String(team._id) : "", teamMembers: team ? await teamMemberNames(team) : me.name,
  });
  notifyEmails(team ? team.members : [me.email], {
    key: `submitted-${s._id}`, type: "submission", title: "Project submitted 📄",
    message: `"${s.projectTitle}" was submitted to "${h.title}" by ${me.name}. You can edit it until judging starts${h.submissionDeadline ? ` or the deadline (${h.submissionDeadline})` : ""}.`,
    link: "/participant-dashboard", email: { subject: `HackHub — Project submitted for ${h.title}` },
  });
  res.json(toClient(s));
}));
// Any member of the submitting team can update the entry — until judging starts.
app.put("/api/submissions/:id", ...participantOnly, wrap(async (req, res) => {
  const me = await loadParticipant(req, res); if (!me) return;
  const sub = validObjectId(req.params.id) ? await Submission.findById(req.params.id) : null;
  if (!sub) return fail(res, 404, "Submission not found.");
  const team = sub.teamId && validObjectId(sub.teamId) ? await Team.findById(sub.teamId) : null;
  const mine = sub.participantEmail === me.email || (team && team.members.includes(me.email));
  if (!mine) return fail(res, 403, "This isn't your team's submission.");
  if ((await evaluationsOfSubmission(sub._id)) > 0) return fail(res, 409, "Judges have already scored this project, so it can no longer be edited.");
  const h = await Hackathon.findById(sub.hackathonId).lean();
  const problem = await submissionProblem(h, me);
  if (problem) return fail(res, 400, problem);
  const patch = {};
  SUBMISSION_FIELDS.forEach((k) => { if (k !== "hackathonId" && req.body[k] !== undefined) patch[k] = req.body[k]; });
  if ("projectTitle" in patch && !String(patch.projectTitle).trim()) return fail(res, 400, "Title is required.");
  if ("description" in patch && !String(patch.description).trim()) return fail(res, 400, "Description is required.");
  if (!isHttpUrl(patch.githubLink) || !isHttpUrl(patch.demoLink)) return fail(res, 400, "Links must start with http:// or https://");
  // Only re-check the file if it actually changed (older uploads stay editable).
  if ((patch.fileName ?? sub.fileName) !== sub.fileName || (patch.fileData ?? sub.fileData) !== sub.fileData) {
    const fileProblem = validateFileUpload(patch.fileName ?? sub.fileName, patch.fileData ?? sub.fileData);
    if (fileProblem) return fail(res, 400, fileProblem);
  }
  if (team) patch.teamMembers = await teamMemberNames(team);
  Object.assign(sub, patch);
  await sub.save();
  res.json(toClient(sub));
}));
// A project that judges have scored can never be removed — by anyone, admins included.
app.delete("/api/submissions/:id", requireAuth, wrap(async (req, res) => {
  const sub = validObjectId(req.params.id) ? await Submission.findById(req.params.id) : null;
  if (!sub) return fail(res, 404, "Submission not found.");
  const actor = await loadActor(req);
  const staff = actor && ["admin", "organizer"].includes(actor.role) && (await canManageHackathon(actor, sub.hackathonId));
  let owner = false;
  if (actor?.role === "participant") {
    const me = norm(actor.email);
    const team = sub.teamId && validObjectId(sub.teamId) ? await Team.findById(sub.teamId) : null;
    owner = sub.participantEmail === me || !!team?.members.includes(me);
  }
  if (!staff && !owner) return fail(res, 403, "You don't have permission to remove this submission.");
  const n = await evaluationsOfSubmission(sub._id);
  if (n > 0) return fail(res, 409, `This project has already been evaluated by ${n} judge${n === 1 ? "" : "s"} and can't be removed.`);
  await Submission.findByIdAndDelete(sub._id);
  res.json({ ok: true });
}));

// ---- Evaluations ----
app.get("/api/evaluations", wrap(async (req, res) => {
  res.json((await Evaluation.find().lean()).map(toClient));
}));
app.post("/api/evaluations", requireAuth, requireRole("judge"), wrap(async (req, res) => {
  const me = await loadActor(req);
  if (!me || (me.status && me.status !== "Active")) return fail(res, 403, "Your account isn't active.");
  const judgeEmail = norm(me.email);
  const { submissionId } = req.body;
  const sub = validObjectId(submissionId) ? await Submission.findById(submissionId) : null;
  if (!sub) return fail(res, 404, "Submission not found.");
  if (!(await Assignment.exists({ hackathonId: sub.hackathonId, judgeEmail }))) {
    return fail(res, 403, "You're not assigned as a judge for this hackathon.");
  }
  if (await Hackathon.exists({ _id: sub.hackathonId, closed: true })) {
    return fail(res, 409, "This hackathon has been closed — judging is over.");
  }
  // Judging can't begin before the hackathon starts (otherwise the team gets locked on an upcoming event).
  const evalHack = validObjectId(sub.hackathonId) ? await Hackathon.findById(sub.hackathonId).lean() : null;
  if (evalHack?.startDate && evalHack.startDate > todayStr()) {
    return fail(res, 409, `This hackathon hasn't started yet (starts ${evalHack.startDate}) — judging opens once it begins.`);
  }
  if (await Evaluation.exists({ submissionId: String(sub._id), judgeEmail })) {
    return fail(res, 409, "You've already evaluated this project. Evaluations are final.");
  }
  if (!String(req.body.feedback || "").trim()) return fail(res, 400, "Feedback is required.");
  // Every rubric criterion needs a score between 0 and its maximum.
  const config = await getOrCreateScoringConfig();
  const scores = {};
  for (const c of config.criteria) {
    const v = req.body.scores?.[c.id];
    if (v === undefined || v === null || v === "" || !Number.isFinite(Number(v))) return fail(res, 400, `Enter a score for ${c.name}.`);
    if (Number(v) < 0 || Number(v) > c.weight) return fail(res, 400, `${c.name} must be between 0 and ${c.weight}.`);
    scores[c.id] = Number(v);
  }
  try {
    const e = await Evaluation.create({
      submissionId: String(sub._id), judgeEmail, judgeName: me.name || judgeEmail,
      feedback: String(req.body.feedback).trim(), scores,
      innovation: scores.innovation ?? 0, design: scores.design ?? 0, functionality: scores.functionality ?? 0,
    });
    await Submission.findByIdAndUpdate(sub._id, { status: "Evaluated" });
    res.json(toClient(e));
  } catch (err) {
    if (err.code === 11000) return fail(res, 409, "You've already evaluated this project. Evaluations are final.");
    throw err;
  }
}));

// ---- Judge Assignments ----
app.get("/api/assignments", wrap(async (req, res) => {
  res.json((await Assignment.find().lean()).map(toClient));
}));
app.post("/api/assignments", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const { hackathonId, judgeEmail } = req.body;
  if (!(await canManageHackathon(await loadActor(req), hackathonId))) return res.status(403).json({ error: "Not allowed for this category." });
  const email = norm(judgeEmail);
  if (!email) {
    for (const a of await Assignment.find({ hackathonId }).lean()) {
      const n = await evaluationsByJudge(a.judgeEmail, hackathonId);
      if (n > 0) return fail(res, 409, `${a.judgeEmail} has already evaluated ${n} project${n === 1 ? "" : "s"} here, so the judges can't be cleared.`);
    }
    await Assignment.deleteMany({ hackathonId });
    return res.json({ ok: true });
  }
  const judge = await Users.findOne({ email }).lean();
  if (!judge || judge.role !== "judge") return fail(res, 400, "That account isn't a judge.");
  const existed = await Assignment.exists({ hackathonId, judgeEmail: email });
  const a = await Assignment.findOneAndUpdate(
    { hackathonId, judgeEmail: email },
    { hackathonId, judgeEmail: email },
    { upsert: true, new: true }
  );
  if (!existed) notifyAssignedJudge(judge, await Hackathon.findById(hackathonId).lean());
  res.json(toClient(a));
}));
app.delete("/api/assignments", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const { hackathonId, judgeEmail } = req.body;
  if (!(await canManageHackathon(await loadActor(req), hackathonId))) return res.status(403).json({ error: "Not allowed for this category." });
  const email = norm(judgeEmail);
  if (!hackathonId || !email) return res.status(400).json({ error: "Missing fields" });
  const done = await evaluationsByJudge(email, hackathonId);
  if (done > 0) return fail(res, 409, `This judge has already evaluated ${done} project${done === 1 ? "" : "s"} in this hackathon, so they can't be removed. Their scores are part of the results.`);
  await Assignment.deleteOne({ hackathonId, judgeEmail: email });
  res.json({ ok: true });
}));

function notifyAssignedJudge(judge, h) {
  if (!judge || !h) return;
  notify(judge, { key: `judge-${h._id}`, type: "hackathon", title: "You've been assigned as a judge ⚖️",
    message: `You'll judge "${h.title}" (${h.startDate} → ${h.endDate}). Submissions appear in your Judge Dashboard.`,
    link: "/judge-dashboard", email: { subject: `HackHub — You're judging ${h.title}` } });
}

// Member 2 — Judge Specialization: assign the best-matching active judges automatically.
// Judges whose specializations match the hackathon's categories/theme come first; among them,
// whoever has the fewest active assignments is picked (spreads the work).
app.post("/api/hackathons/:id/auto-assign-judges", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  if (!(await canManageHackathon(actor, req.params.id))) return fail(res, 403, "Not allowed for this category.");
  const h = await Hackathon.findById(req.params.id).lean();
  if (!h) return fail(res, 404, "Hackathon not found.");
  if (h.archived) return fail(res, 400, "This hackathon is archived.");
  const want = Math.min(Math.max(parseInt(req.body.count, 10) || 3, 1), 10);
  const current = (await Assignment.find({ hackathonId: req.params.id }).lean()).map((a) => a.judgeEmail);
  const need = want - current.length;
  if (need <= 0) return res.json({ assigned: [], message: `Already has ${current.length} judge(s).` });
  const judges = await Users.find({ role: "judge", status: "Active", email: { $nin: current } }).lean();
  const activeIds = (await Hackathon.find({ archived: { $ne: true } }, { _id: 1 }).lean()).map((x) => String(x._id));
  const load = await Assignment.aggregate([{ $match: { hackathonId: { $in: activeIds } } }, { $group: { _id: "$judgeEmail", n: { $sum: 1 } } }]);
  const loadOf = (e) => load.find((l) => l._id === e)?.n || 0;
  const ranked = judges
    .map((j) => ({ j, matches: specializationMatches(j.specializations, h) }))
    .filter((r) => r.matches.length)
    .sort((a, b) => b.matches.length - a.matches.length || loadOf(a.j.email) - loadOf(b.j.email));
  const picked = ranked.slice(0, need);
  for (const { j } of picked) {
    await Assignment.updateOne({ hackathonId: req.params.id, judgeEmail: j.email }, { hackathonId: req.params.id, judgeEmail: j.email }, { upsert: true });
    notifyAssignedJudge(j, h);
  }
  res.json({
    assigned: picked.map(({ j, matches }) => ({ email: j.email, name: j.name, matches })),
    message: picked.length < need
      ? `Only ${picked.length} matching judge(s) available — assign the rest by hand.`
      : `Assigned ${picked.length} judge(s) by specialization.`,
  });
}));

// Mentor Assignments 
app.get("/api/mentor-assignments", wrap(async (req, res) => {
  res.json((await MentorAssignment.find().lean()).map(toClient));
}));
app.post("/api/mentor-assignments", requireAuth, requireRole("organizer", "admin"), wrap(async (req, res) => {
  const { hackathonId, mentorEmail } = req.body;
  if (!(await canManageHackathon(await loadActor(req), hackathonId))) return res.status(403).json({ error: "Not allowed for this category." });
  const email = norm(mentorEmail);
  if (!email) {
    await MentorAssignment.deleteOne({ hackathonId });
    return res.json({ ok: true });
  }
  const mentor = await Users.findOne({ email }).lean();
  if (!mentor || mentor.role !== "mentor") return fail(res, 400, "That account isn't a mentor.");
  const before = await MentorAssignment.findOne({ hackathonId }).lean();
  const a = await MentorAssignment.findOneAndUpdate(
    { hackathonId },
    { hackathonId, mentorEmail: email },
    { upsert: true, new: true }
  );
  if (before?.mentorEmail !== email) {
    const h = await Hackathon.findById(hackathonId).lean();
    if (h) notify(mentor, { key: `mentor-${h._id}`, type: "hackathon", title: "You've been assigned as a mentor 🧭",
      message: `You'll mentor the teams of "${h.title}" (${h.startDate} → ${h.endDate}). Share messages, files and videos from your Mentor Dashboard.`,
      link: "/mentor-dashboard", email: { subject: `HackHub — You're mentoring ${h.title}` } });
  }
  res.json(toClient(a));
}));

// ---- Questions ----
app.get("/api/questions", wrap(async (req, res) => {
  res.json((await Question.find().lean()).map(toClient));
}));
app.post("/api/questions", wrap(async (req, res) => {
  const body = { ...req.body };

  // Mentor-initiated message: has answer/answererEmail but no question text
  const isMentorMessage =
    !body.question &&
    (body.answer || body.answererEmail) &&
    body.answererRole === "mentor";

  if (isMentorMessage) {
    // Store as a mentor_message type — no asker required
    const q = await Question.create({
      hackathonId: body.hackathonId,
      type: "mentor_message",
      answer: body.answer,
      answererEmail: norm(body.answererEmail),
      answererName: body.answererName,
      answererRole: "mentor",
      answeredAt: Date.now(),
    });
    return res.json(toClient(q));
  }

  // Normal participant question
  if (!body.question) return res.status(400).json({ error: "Question text is required." });
  const q = await Question.create({
    ...body,
    type: "question",
    askerEmail: norm(body.askerEmail),
  });
  res.json(toClient(q));
}));
app.patch("/api/questions/:id", wrap(async (req, res) => {
  const q = await Question.findByIdAndUpdate(req.params.id, { ...req.body, answeredAt: Date.now() }, { new: true });
  res.json(toClient(q));
}));


// ════════════════════════════════════════════════════════════════════════════
//  Member 3 — Closing a hackathon & certificates (Member 2 items 6–8 are the same)
// ════════════════════════════════════════════════════════════════════════════

// Average total score per submission (same rule as the client leaderboard).
const evalTotal = (ev) => (ev.scores && typeof ev.scores === "object" && Object.keys(ev.scores).length)
  ? Object.values(ev.scores).reduce((s, v) => s + (Number(v) || 0), 0)
  : (Number(ev.innovation) || 0) + (Number(ev.design) || 0) + (Number(ev.functionality) || 0);

// Who gets a certificate when a hackathon closes:
//  • participants — everyone on a team (or individual) that submitted a project; the top 3 judged
//    projects get "1st/2nd/3rd Place" certificates of achievement
//  • judges — assigned judges who evaluated at least one project here
//  • mentor — the assigned mentor
//  • organizer — whoever created the hackathon (an admin creator gets an admin certificate)
//  • admin — the admin who closed it
// Blocked/rejected/deleted accounts are skipped.
async function eligibleRecipients(h, closingAdmin) {
  const hid = String(h._id);
  const out = new Map(); // `${email}|${role}` → recipient
  const add = (email, role, extra = {}) => {
    const e = norm(email);
    if (!e) return;
    const k = `${e}|${role}`;
    if (!out.has(k)) out.set(k, { email: e, role, ...extra });
  };
  const subs = await Submission.find({ hackathonId: hid }).lean();
  const evals = await Evaluation.find({ submissionId: { $in: subs.map((s) => String(s._id)) } }).lean();
  const ranked = subs
    .map((s) => {
      const ev = evals.filter((e) => e.submissionId === String(s._id));
      return { s, n: ev.length, avg: ev.length ? ev.map(evalTotal).reduce((a, b) => a + b, 0) / ev.length : null };
    })
    .filter((r) => r.avg != null)
    .sort((a, b) => b.avg - a.avg || b.n - a.n);
  const placeOf = new Map(ranked.slice(0, 3).map((r, i) => [String(r.s._id), i + 1]));
  for (const s of subs) {
    const team = s.teamId && validObjectId(s.teamId) ? await Team.findById(s.teamId).lean() : null;
    const members = team ? team.members : [s.participantEmail];
    for (const m of members) {
      add(m, "participant", { place: placeOf.get(String(s._id)) || null, teamName: team?.name || "", projectTitle: s.projectTitle || "" });
    }
  }
  const judgedBy = new Set(evals.map((e) => norm(e.judgeEmail)));
  for (const a of await Assignment.find({ hackathonId: hid }).lean()) {
    if (judgedBy.has(norm(a.judgeEmail))) add(a.judgeEmail, "judge");
  }
  const ma = await MentorAssignment.findOne({ hackathonId: hid }).lean();
  if (ma?.mentorEmail) add(ma.mentorEmail, "mentor");
  const creator = h.organizerEmail && h.organizerEmail !== "system" ? await Users.findOne({ email: norm(h.organizerEmail) }).lean() : null;
  if (creator) add(creator.email, creator.role === "admin" ? "admin" : "organizer");
  if (closingAdmin) add(closingAdmin.email, "admin");

  const users = await Users.find({ email: { $in: [...out.values()].map((r) => r.email) } }).lean();
  return [...out.values()]
    .map((r) => ({ ...r, user: users.find((u) => norm(u.email) === r.email) }))
    .filter((r) => r.user && !["Blocked", "Rejected"].includes(r.user.status))
    // Each role only for accounts that really have it (e.g. a judge who became something else).
    .filter((r) => r.role === "admin" ? r.user.role === "admin" : r.role === "participant" ? r.user.role === "participant" : r.user.role === r.role);
}

// Certificate IDs are unique and say which role they were issued for, e.g.
//   HH-PAR-2026-7F3A-91C2 (participant)   HH-WIN-2026-… (1st–3rd place participant)
//   HH-JDG-… judge · HH-MEN-… mentor · HH-ORG-… organizer · HH-ADM-… admin
// so the same person gets a different ID for each role they held in a hackathon.
const CERT_ROLE_PREFIX = { participant: "PAR", judge: "JDG", mentor: "MEN", organizer: "ORG", admin: "ADM" };
const newCertCode = (role, place) => {
  const prefix = role === "participant" && place ? "WIN" : (CERT_ROLE_PREFIX[role] || "GEN");
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase().replace(/(.{4})(.{4})/, "$1-$2");
  return `HH-${prefix}-${new Date().getFullYear()}-${rand}`;
};
// Digital seal over the fields that make the certificate what it is.
const certSignature = (c) => crypto.createHmac("sha256", JWT_SECRET)
  .update([c.code, norm(c.recipientEmail), c.recipientName, c.role, c.place || "", String(c.hackathonId), c.hackathonTitle].join("|"))
  .digest("hex");
const certSealOk = (c) => !!c.signature && c.signature === certSignature(c);
// The default signature printed on every certificate (same for everyone, set once in .env).
const CERT_SIGNER = {
  name: process.env.CERT_SIGNER_NAME || "Hackathon Director",
  title: process.env.CERT_SIGNER_TITLE || "SmartHack Organizing Committee",
};
const certPdfFor = (c) => buildCertificatePdf({
  recipientName: c.recipientName, role: c.role, place: c.place, hackathonTitle: c.hackathonTitle,
  startDate: c.startDate, endDate: c.endDate, location: c.location, teamName: c.teamName,
  projectTitle: c.projectTitle, issuedAt: c.createdAt || new Date(), code: c.code,
  signerName: CERT_SIGNER.name, signerTitle: CERT_SIGNER.title,
  seal: c.signature ? c.signature.slice(0, 16).toUpperCase() : "",
});
const certFileName = (c) => `HackHub-Certificate-${String(c.hackathonTitle || "hackathon").replace(/[^A-Za-z0-9]+/g, "-")}-${c.role}.pdf`;
const ROLE_LABEL = { participant: "participant", judge: "judge", mentor: "mentor", organizer: "organizer", admin: "admin" };

// Public address of the web app, used for links in emails (set CLIENT_URL in .env when deployed).
const CLIENT_URL = (process.env.CLIENT_URL || "http://localhost:5173").replace(/\/+$/, "");
const verifyUrl = (code) => `${CLIENT_URL}/verify-certificate/${encodeURIComponent(code)}`;
async function emailCertificate(cert) {
  try {
    const user = await Users.findOne({ email: cert.recipientEmail }).lean();
    const name = user?.name || cert.recipientName;
    const what = cert.place ? `your ${["", "1st", "2nd", "3rd"][cert.place]} place certificate` : `your ${ROLE_LABEL[cert.role]} certificate`;
    await sendEmail({
      to: cert.recipientEmail,
      subject: `HackHub — Your certificate for ${cert.hackathonTitle} 🎓`,
      text: `Hi ${name},\n\n"${cert.hackathonTitle}" has officially closed. Thank you for taking part! ${what[0].toUpperCase() + what.slice(1)} is attached as a PDF.\n\nCertificate ID: ${cert.code}\nVerify it: ${verifyUrl(cert.code)}\nYou can also download it any time from "My Certificates" on HackHub.\n\n— The HackHub Team`,
      html: `<p>Hi ${escapeHtml(name)},</p><p><b>${escapeHtml(cert.hackathonTitle)}</b> has officially closed. Thank you for taking part! ${escapeHtml(what[0].toUpperCase() + what.slice(1))} is attached as a PDF.</p><p>Certificate ID: <code>${cert.code}</code><br>Anyone can verify it at <a href="${escapeHtml(verifyUrl(cert.code))}">${escapeHtml(verifyUrl(cert.code))}</a><br>You can also download it any time from <b>My Certificates</b> on HackHub.</p><p>— The HackHub Team</p>`,
      attachments: [{ filename: certFileName(cert), content: certPdfFor(cert), contentType: "application/pdf" }],
    });
    await Certificate.updateOne({ _id: cert._id }, { emailedAt: new Date(), emailError: "" });
  } catch (e) {
    console.error(`Certificate email to ${cert.recipientEmail} failed:`, e.message);
    await Certificate.updateOne({ _id: cert._id }, { emailError: e.message.slice(0, 300) });
  }
}

// Creates any missing certificates for a hackathon. Returns the newly created ones.
async function issueCertificates(h, closingAdmin) {
  const recipients = await eligibleRecipients(h, closingAdmin);
  // Closed automatically (no admin pressed the button): every active admin oversaw it.
  if (!closingAdmin) {
    const have = new Set(recipients.map((r) => `${r.email}|${r.role}`));
    for (const a of await Users.find({ role: "admin", status: "Active" }).lean()) {
      const e = norm(a.email);
      if (!have.has(`${e}|admin`)) recipients.push({ email: e, role: "admin", user: a });
    }
  }
  const created = [];
  for (const r of recipients) {
    if (await Certificate.exists({ hackathonId: String(h._id), recipientEmail: r.email, role: r.role })) continue;
    for (let attempt = 0; attempt < 3; attempt++) {
      const doc = {
        code: newCertCode(r.role, r.place), hackathonId: String(h._id), hackathonTitle: h.title,
        startDate: h.startDate, endDate: h.endDate, location: h.location,
        recipientEmail: r.email, recipientName: pdfSafeName(r.user.name, r.user.username || r.email.split("@")[0]),
        role: r.role, place: r.place || null, teamName: r.teamName || "", projectTitle: r.projectTitle || "",
        issuedBy: closingAdmin ? closingAdmin.email : "system",
      };
      doc.signature = certSignature(doc);
      try { created.push(await Certificate.create(doc)); break; }
      catch (e) {
        if (e.code !== 11000) throw e;
        // Same person+role already has one → stop; a clashing random ID → try a new one.
        if (await Certificate.exists({ hackathonId: String(h._id), recipientEmail: r.email, role: r.role })) break;
      }
    }
  }
  return created;
}

// Locks a hackathon for good and issues + emails its certificates. Used by the admin's
// "Close hackathon" button and by the automatic hourly job (closingAdmin = null).
async function closeAndIssue(h, closingAdmin) {
  const by = closingAdmin ? closingAdmin.email : "system";
  const closed = await Hackathon.findOneAndUpdate(
    { _id: h._id, closed: { $ne: true } },
    { $set: { closed: true, closedAt: new Date(), closedBy: by, archived: true, archivedAt: h.archivedAt || new Date(), archivedReason: "closed", archivedBy: by } },
    { new: true }
  );
  if (!closed) return null; // someone else closed it first
  const created = await issueCertificates(closed, closingAdmin);
  // Email in the background so nobody is kept waiting.
  (async () => {
    for (const c of created) {
      await emailCertificate(c);
      notify({ email: c.recipientEmail, name: c.recipientName }, {
        key: `cert-${c._id}`, type: "info", title: "Your certificate is ready 🎓",
        message: `Your ${c.place ? ["", "1st", "2nd", "3rd"][c.place] + " place" : ROLE_LABEL[c.role]} certificate for "${c.hackathonTitle}" is ready to download. Certificate ID: ${c.code}`,
        link: "/certificates",
      });
    }
  })().catch((e) => console.error("Certificate mailing:", e.message));
  const byRole = {};
  created.forEach((c) => { byRole[c.role] = (byRole[c.role] || 0) + 1; });
  return { closed, created, byRole };
}

// Automatic certificates: once a hackathon is complete it is closed and everyone eligible gets
// their certificate by email, without waiting for an admin. "Complete" means it has ended, its
// closing date has arrived, and either every project is judged or the judging grace period
// (AUTO_CLOSE_GRACE_DAYS after the closing date, default 3) is over.
const AUTO_CLOSE_GRACE_DAYS = Number(process.env.AUTO_CLOSE_GRACE_DAYS ?? 3);
const AUTO_CERTIFICATES = String(process.env.AUTO_CERTIFICATES ?? "true").toLowerCase() !== "false";
async function autoCloseCompleted() {
  if (!AUTO_CERTIFICATES) return [];
  const today = todayStr();
  const done = [];
  const candidates = (await Hackathon.find({ closed: { $ne: true }, archivedReason: { $ne: "deleted" } }).lean())
    .filter((h) => readyToClose(h, today) && hackathonStatus(h, today) === "Ended");
  for (const h of candidates) {
    const unjudged = await Submission.countDocuments({ hackathonId: String(h._id), status: { $ne: "Evaluated" } });
    const grace = new Date(effectiveClosingDate(h) + "T00:00:00");
    grace.setDate(grace.getDate() + AUTO_CLOSE_GRACE_DAYS);
    if (unjudged && grace.toLocaleDateString("en-CA") > today) continue; // judges still have time
    const out = await closeAndIssue(h, null);
    if (out) { done.push(out); console.log(`Auto-closed "${h.title}" — ${out.created.length} certificates issued.`); }
  }
  return done;
}

// What closing would do, without doing it (the admin sees this before confirming).
app.get("/api/hackathons/:id/close-preview", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  if (!validObjectId(req.params.id)) return fail(res, 404, "Hackathon not found.");
  const h = await Hackathon.findById(req.params.id).lean();
  if (!h) return fail(res, 404, "Hackathon not found.");
  const actor = await loadActor(req);
  const recipients = await eligibleRecipients(h, actor);
  const subs = await Submission.find({ hackathonId: String(h._id) }).lean();
  const unjudged = subs.filter((s) => s.status !== "Evaluated").length;
  const byRole = {};
  recipients.forEach((r) => { byRole[r.role] = (byRole[r.role] || 0) + 1; });
  res.json({
    status: hackathonStatus(h, todayStr()), closed: !!h.closed, closingDate: effectiveClosingDate(h),
    readyToClose: readyToClose(h, todayStr()), submissions: subs.length, unjudged,
    certificates: recipients.length, byRole,
    winners: recipients.filter((r) => r.place).sort((a, b) => a.place - b.place)
      .map((r) => ({ place: r.place, name: r.user.name, team: r.teamName, project: r.projectTitle })),
  });
}));

// Member 3 — the admin closes a hackathon: it is locked for good, then certificates are generated
// as PDFs and emailed to every eligible user. Allowed once the event has ended (the closing date is
// when admins are reminded). Unjudged projects need { confirm: true } because closing ends judging.
app.post("/api/hackathons/:id/close", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  if (!validObjectId(req.params.id)) return fail(res, 404, "Hackathon not found.");
  const actor = await loadActor(req);
  const h = await Hackathon.findById(req.params.id).lean();
  if (!h) return fail(res, 404, "Hackathon not found.");
  if (h.closed) return fail(res, 409, "This hackathon is already closed.");
  if (h.archivedReason === "deleted") return fail(res, 400, "Restore this hackathon before closing it.");
  if (hackathonStatus(h, todayStr()) !== "Ended") return fail(res, 400, `"${h.title}" hasn't ended yet (it ends ${h.endDate}).`);
  const unjudged = await Submission.countDocuments({ hackathonId: String(h._id), status: { $ne: "Evaluated" } });
  if (unjudged && req.body.confirm !== true) {
    return fail(res, 409, `${unjudged} project${unjudged === 1 ? " hasn't" : "s haven't"} been judged yet. Closing ends judging for good — those teams still get participation certificates.`, { code: "unjudged", unjudged });
  }
  // Atomic: only one admin (or the automatic job) can close it.
  const out = await closeAndIssue(h, actor);
  if (!out) return fail(res, 409, "This hackathon is already closed.");
  res.json({ ok: true, hackathon: toClient(out.closed), certificates: out.created.length, byRole: out.byRole });
}));

// My certificates (admins can list a hackathon's, or everyone's).
app.get("/api/certificates", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  if (!actor) return fail(res, 401, "Your account no longer exists.");
  const q = {};
  if (actor.role === "admin" && req.query.all === "1") {
    if (req.query.hackathonId) q.hackathonId = String(req.query.hackathonId);
  } else q.recipientEmail = norm(actor.email);
  res.json((await Certificate.find(q).sort({ createdAt: -1 }).lean()).map(toClient));
}));
// Download a certificate PDF (the owner or an admin).
app.get("/api/certificates/:id/pdf", requireAuth, wrap(async (req, res) => {
  if (!validObjectId(req.params.id)) return fail(res, 404, "Certificate not found.");
  const c = await Certificate.findById(req.params.id).lean();
  if (!c) return fail(res, 404, "Certificate not found.");
  const actor = await loadActor(req);
  if (!actor || (actor.role !== "admin" && norm(actor.email) !== c.recipientEmail)) return fail(res, 403, "This isn't your certificate.");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${certFileName(c)}"`);
  res.send(certPdfFor(c));
}));
// Public verification: anyone holding a certificate ID can check it's genuine.
// Shows the holder's name, role, hackathon and whether the certificate is valid.
app.get("/api/certificates/verify/:code", wrap(async (req, res) => {
  const code = String(req.params.code || "").trim().toUpperCase().replace(/\s+/g, "");
  if (!/^HH-[A-Z0-9-]{6,40}$/.test(code)) return res.status(400).json({ valid: false, error: "That doesn't look like a HackHub certificate ID (it starts with HH-)." });
  const c = await Certificate.findOne({ code }).lean();
  if (!c) return res.status(404).json({ valid: false, error: "No certificate has this ID." });
  // Older certificates (issued before the digital seal existed) have no signature: still genuine.
  const sealOk = c.signature ? certSealOk(c) : null;
  const valid = !c.revoked && sealOk !== false;
  const validity = c.revoked ? "Revoked" : sealOk === false ? "Invalid — the record has been altered" : "Valid";
  res.json({ valid, validity, digitallySigned: sealOk === true, code: c.code, recipientName: c.recipientName,
    role: c.role, place: c.place, teamName: c.teamName, projectTitle: c.projectTitle,
    hackathonTitle: c.hackathonTitle, startDate: c.startDate, endDate: c.endDate, location: c.location,
    issuedAt: c.createdAt, signedBy: { name: CERT_SIGNER.name, title: CERT_SIGNER.title } });
}));
// Admin: revoke / restore a certificate (verification then shows it as revoked).
app.patch("/api/certificates/:id/revoke", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  if (!validObjectId(req.params.id)) return fail(res, 404, "Certificate not found.");
  const c = await Certificate.findByIdAndUpdate(req.params.id, { revoked: req.body.revoked !== false }, { new: true }).lean();
  if (!c) return fail(res, 404, "Certificate not found.");
  res.json(toClient(c));
}));
// Admin: email a certificate again (e.g. after fixing SMTP settings).
app.post("/api/certificates/:id/resend", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  if (!validObjectId(req.params.id)) return fail(res, 404, "Certificate not found.");
  const c = await Certificate.findById(req.params.id).lean();
  if (!c) return fail(res, 404, "Certificate not found.");
  await emailCertificate(c);
  const after = await Certificate.findById(c._id).lean();
  if (after.emailError) return fail(res, 502, `Email failed: ${after.emailError}`);
  res.json(toClient(after));
}));

// ════════════════════════════════════════════════════════════════════════════
//  Member 2 — Mentor communication (messages, files & videos)
// ════════════════════════════════════════════════════════════════════════════
// Who may read a hackathon's mentor channel: admins, its organizers, its mentor, registered participants.
async function mentorChannelAccess(actor, hackathonId) {
  if (!actor || !validObjectId(hackathonId)) return { read: false, write: false };
  const isMentor = actor.role === "mentor" && !!(await MentorAssignment.exists({ hackathonId: String(hackathonId), mentorEmail: norm(actor.email) }));
  if (isMentor) return { read: true, write: true };
  if (actor.role === "admin" || (actor.role === "organizer" && (await canManageHackathon(actor, hackathonId)))) return { read: true, write: false, moderate: true };
  if (actor.role === "participant" && (await isRegistered(hackathonId, actor.email))) return { read: true, write: false };
  return { read: false, write: false };
}
const publicMessage = (m) => {
  const o = toClient(m);
  if (o.publishedAt instanceof Date) o.publishedAt = o.publishedAt.getTime();
  return o;
};

app.get("/api/mentor-messages", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  const { hackathonId } = req.query;
  const access = await mentorChannelAccess(actor, hackathonId);
  if (!access.read) return fail(res, 403, "Join this hackathon to see its mentor messages.");
  const q = { hackathonId: String(hackathonId) };
  // Participants only see finished posts; the mentor also sees their own drafts.
  if (!access.write) q.published = true;
  else q.$or = [{ published: true }, { mentorEmail: norm(actor.email) }];
  res.json((await MentorMessage.find(q).sort({ createdAt: -1 }).lean()).map(publicMessage));
}));
// Step 1: the mentor creates the message, saying how many files will follow.
app.post("/api/mentor-messages", requireAuth, requireRole("mentor"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  const { hackathonId } = req.body;
  const text = String(req.body.text || "").trim();
  const files = Array.isArray(req.body.files) ? req.body.files : []; // [{ name, size }] — details only
  const access = await mentorChannelAccess(actor, hackathonId);
  if (!access.write) return fail(res, 403, "You're not the mentor of this hackathon.");
  const h = await Hackathon.findById(hackathonId).lean();
  if (h?.closed) return fail(res, 409, "This hackathon is closed.");
  if (!text && !files.length) return fail(res, 400, "Write a message or attach at least one file.");
  if (text.length > 4000) return fail(res, 400, "Message is too long (max 4000 characters).");
  if (files.length > MENTOR_MAX_FILES) return fail(res, 400, `Attach at most ${MENTOR_MAX_FILES} files per message.`);
  for (const f of files) { const p = validateMentorFileMeta(f.name, f.size); if (p) return fail(res, 400, p); }
  const m = await MentorMessage.create({
    hackathonId: String(hackathonId), mentorEmail: norm(actor.email), mentorName: actor.name,
    text, expectedFiles: files.length, published: files.length === 0, publishedAt: files.length ? null : new Date(),
  });
  if (m.published) announceMentorMessage(m, h);
  res.json(publicMessage(m));
}));
// Step 2: one request per file (keeps each request under the upload limit).
app.post("/api/mentor-messages/:id/files", requireAuth, requireRole("mentor"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  const m = validObjectId(req.params.id) ? await MentorMessage.findById(req.params.id) : null;
  if (!m) return fail(res, 404, "Message not found.");
  if (m.mentorEmail !== norm(actor.email)) return fail(res, 403, "This isn't your message.");
  if (m.published) return fail(res, 409, "This message is already published.");
  if (m.attachments.length >= Math.min(m.expectedFiles, MENTOR_MAX_FILES)) return fail(res, 400, "All files for this message are already uploaded.");
  const { name, data } = req.body;
  const check = validateMentorFile(name, data);
  if (check.problem) return fail(res, 400, check.problem);
  const mime = (String(data).match(/^data:([^;,]*)/) || [])[1] || "application/octet-stream";
  const f = await MentorFile.create({ messageId: String(m._id), hackathonId: m.hackathonId, name, mimeType: mime, size: check.bytes, data });
  m.attachments.push({ fileId: String(f._id), name, mimeType: mime, size: check.bytes, kind: fileKind(name) });
  await m.save();
  res.json(publicMessage(m));
}));
// Step 3: publish (participants are notified now, never about a half-uploaded post).
app.post("/api/mentor-messages/:id/publish", requireAuth, requireRole("mentor"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  const m = validObjectId(req.params.id) ? await MentorMessage.findById(req.params.id) : null;
  if (!m) return fail(res, 404, "Message not found.");
  if (m.mentorEmail !== norm(actor.email)) return fail(res, 403, "This isn't your message.");
  if (!m.published) {
    if (!m.text && !m.attachments.length) return fail(res, 400, "Nothing to publish — the files didn't upload.");
    m.published = true; m.publishedAt = new Date(); m.expectedFiles = m.attachments.length;
    await m.save();
    announceMentorMessage(m, await Hackathon.findById(m.hackathonId).lean());
  }
  res.json(publicMessage(m));
}));
async function announceMentorMessage(m, h) {
  if (!h) return;
  const n = m.attachments.length;
  const preview = m.text ? (m.text.length > 140 ? m.text.slice(0, 140) + "…" : m.text) : "";
  notifyEmails(await registeredEmails(h._id), {
    key: `mmsg-${m._id}`, type: "info", title: `New from your mentor ${m.mentorName} 🧭`,
    message: `${h.title}: ${preview || ""}${n ? `${preview ? " — " : ""}${n} file${n === 1 ? "" : "s"} to download` : ""}`,
    link: `/mentor-resources/${h._id}`, email: { subject: `HackHub — New mentor message for ${h.title}` },
  });
}
// Download one shared file (anyone who can read the channel).
app.get("/api/mentor-files/:fileId", requireAuth, wrap(async (req, res) => {
  const f = validObjectId(req.params.fileId) ? await MentorFile.findById(req.params.fileId).lean() : null;
  if (!f) return fail(res, 404, "File not found.");
  const actor = await loadActor(req);
  const access = await mentorChannelAccess(actor, f.hackathonId);
  if (!access.read) return fail(res, 403, "Join this hackathon to download its files.");
  const msg = await MentorMessage.findById(f.messageId).lean();
  if (!msg || (!msg.published && !access.write)) return fail(res, 404, "File not found.");
  const payload = String(f.data).split(",")[1] || "";
  const buf = Buffer.from(payload, "base64");
  if (actor.role === "participant") {
    await MentorMessage.updateOne({ _id: f.messageId, "attachments.fileId": String(f._id) }, { $inc: { "attachments.$.downloads": 1 } });
  }
  res.setHeader("Content-Type", f.mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${String(f.name).replace(/[^\w.\- ]+/g, "_")}"`);
  res.setHeader("Content-Length", buf.length);
  res.send(buf);
}));
app.delete("/api/mentor-messages/:id", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  const m = validObjectId(req.params.id) ? await MentorMessage.findById(req.params.id).lean() : null;
  if (!m) return res.json({ ok: true });
  const access = await mentorChannelAccess(actor, m.hackathonId);
  const own = m.mentorEmail === norm(actor?.email);
  if (!own && !access.moderate) return fail(res, 403, "You can only delete your own messages.");
  await MentorFile.deleteMany({ messageId: String(m._id) });
  await MentorMessage.deleteOne({ _id: m._id });
  res.json({ ok: true });
}));

// ════════════════════════════════════════════════════════════════════════════
//  Private file sharing — participants ⇄ their assigned mentor
// ════════════════════════════════════════════════════════════════════════════
// Who is on the other side of the exchange for this user in this hackathon.
async function fileShareContext(actor, hackathonId) {
  if (!actor || !validObjectId(hackathonId)) return { ok: false, status: 404, error: "Hackathon not found." };
  const h = await Hackathon.findById(hackathonId).lean();
  if (!h) return { ok: false, status: 404, error: "Hackathon not found." };
  const hid = String(h._id);
  const ma = await MentorAssignment.findOne({ hackathonId: hid }).lean();
  const mentorEmail = norm(ma?.mentorEmail);
  const me = norm(actor.email);
  if (actor.role === "mentor") {
    if (mentorEmail !== me) return { ok: false, status: 403, error: "You're not the mentor of this hackathon." };
    return { ok: true, h, mode: "mentor", mentorEmail };
  }
  if (actor.role === "participant") {
    if (!(await isRegistered(hid, me))) return { ok: false, status: 403, error: "Join this hackathon to share files with its mentor." };
    return { ok: true, h, mode: "participant", mentorEmail };
  }
  if (actor.role === "admin" || (actor.role === "organizer" && (await canManageHackathon(actor, hid)))) {
    return { ok: true, h, mode: "moderator", mentorEmail };
  }
  return { ok: false, status: 403, error: "You can't view this hackathon's shared files." };
}
const shareOut = (f) => {
  const o = toClient(f);
  if (o.updatedAt instanceof Date) o.updatedAt = o.updatedAt.getTime();
  return o;
};

// The people this user can send files to (mentor ⇢ participants & teams, participant ⇢ mentor).
app.get("/api/file-shares/contacts", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  const ctx = await fileShareContext(actor, req.query.hackathonId);
  if (!ctx.ok) return fail(res, ctx.status, ctx.error);
  const hid = String(ctx.h._id);
  const mentor = ctx.mentorEmail ? await Users.findOne({ email: ctx.mentorEmail }).lean() : null;
  const out = { mode: ctx.mode, hackathon: { id: hid, title: ctx.h.title, closed: !!ctx.h.closed },
    mentor: mentor ? { email: norm(mentor.email), name: mentor.name } : null, participants: [], teams: [] };
  if (ctx.mode !== "participant") {
    const emails = await registeredEmails(hid);
    const users = await Users.find({ email: { $in: emails.map(norm) } }).lean();
    const teams = await Team.find({ hackathonId: hid }).lean();
    out.participants = users.filter((u) => u.status !== "Blocked").map((u) => {
      const t = teams.find((x) => x.members.includes(norm(u.email)));
      return { email: norm(u.email), name: u.name, teamId: t ? String(t._id) : "", teamName: t?.name || "" };
    }).sort((a, b) => a.name.localeCompare(b.name));
    out.teams = teams.map((t) => ({ id: String(t._id), name: t.name, members: t.members }));
  }
  res.json(out);
}));

// List the shares this user sent or received (moderators see all of the hackathon's).
app.get("/api/file-shares", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  const ctx = await fileShareContext(actor, req.query.hackathonId);
  if (!ctx.ok) return fail(res, ctx.status, ctx.error);
  const me = norm(actor.email);
  const q = { hackathonId: String(ctx.h._id), fileId: { $ne: "" } };
  if (ctx.mode !== "moderator") q.$or = [{ senderEmail: me }, { recipientEmails: me }];
  res.json((await FileShare.find(q).sort({ createdAt: -1 }).lean()).map(shareOut));
}));

// Send one file. Body: { hackathonId, name, data (data URL), note?, to?: [emails], teamId? }
//  • participant: always goes to the hackathon's assigned mentor (`to` is ignored)
//  • mentor: `to` = participant emails registered in the hackathon, or `teamId` = a whole team
app.post("/api/file-shares", requireAuth, requireRole("participant", "mentor"), wrap(async (req, res) => {
  const actor = await loadActor(req);
  const ctx = await fileShareContext(actor, req.body.hackathonId);
  if (!ctx.ok) return fail(res, ctx.status, ctx.error);
  if (ctx.h.closed) return fail(res, 409, "This hackathon is closed, so files can no longer be shared.");
  const note = String(req.body.note || "").trim();
  if (note.length > 1000) return fail(res, 400, "The note is too long (max 1000 characters).");
  const { name, data } = req.body;
  const check = validateMentorFile(name, data); // allowed types, size and real file contents
  if (check.problem) return fail(res, 400, check.problem);
  const hid = String(ctx.h._id);
  let recipients = [], teamId = "", teamName = "";
  if (ctx.mode === "participant") {
    if (!ctx.mentorEmail) return fail(res, 409, "This hackathon doesn't have a mentor assigned yet.");
    recipients = [ctx.mentorEmail];
  } else {
    if (req.body.teamId) {
      const t = validObjectId(req.body.teamId) ? await Team.findOne({ _id: req.body.teamId, hackathonId: hid }).lean() : null;
      if (!t) return fail(res, 404, "Team not found in this hackathon.");
      recipients = t.members.map(norm); teamId = String(t._id); teamName = t.name;
    } else {
      const wanted = [...new Set((Array.isArray(req.body.to) ? req.body.to : [req.body.to]).map(norm).filter(Boolean))];
      if (!wanted.length) return fail(res, 400, "Choose who should receive the file.");
      const registered = new Set((await registeredEmails(hid)).map(norm));
      const outsider = wanted.find((e) => !registered.has(e));
      if (outsider) return fail(res, 403, `${outsider} isn't a participant of this hackathon.`);
      recipients = wanted;
    }
    if (!recipients.length) return fail(res, 400, "That team has no members.");
  }
  const mime = (String(data).match(/^data:([^;,]*)/) || [])[1] || "application/octet-stream";
  const share = await FileShare.create({
    hackathonId: hid, senderEmail: norm(actor.email), senderName: actor.name, senderRole: ctx.mode,
    recipientEmails: recipients, teamId, teamName, note, name, mimeType: mime, size: check.bytes, kind: fileKind(name),
  });
  try {
    const f = await MentorFile.create({ messageId: `share:${share._id}`, hackathonId: hid, name, mimeType: mime, size: check.bytes, data });
    share.fileId = String(f._id);
    await share.save();
  } catch (e) {
    await FileShare.deleteOne({ _id: share._id });
    throw e;
  }
  const link = `/shared-files/${hid}`;
  notifyEmails(recipients, {
    key: `share-${share._id}`, type: "info",
    title: ctx.mode === "participant" ? `New file from ${actor.name} 📎` : `Your mentor ${actor.name} sent you a file 📎`,
    message: `${ctx.h.title}: "${name}"${note ? ` — ${note.length > 120 ? note.slice(0, 120) + "…" : note}` : ""}`,
    link, email: { subject: `HackHub — New shared file for ${ctx.h.title}` },
  });
  res.json(shareOut(share));
}));

// Admin overview: every file shared between mentors and participants, across all hackathons.
app.get("/api/admin/file-shares", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const q = { fileId: { $ne: "" } };
  if (req.query.hackathonId) q.hackathonId = String(req.query.hackathonId);
  const shares = await FileShare.find(q).sort({ createdAt: -1 }).lean();
  const hackathons = await Hackathon.find({ _id: { $in: [...new Set(shares.map((s) => s.hackathonId))].filter(validObjectId) } }).lean();
  const titleOf = new Map(hackathons.map((h) => [String(h._id), h.title]));
  const emails = [...new Set(shares.flatMap((s) => [s.senderEmail, ...s.recipientEmails]))];
  const users = await Users.find({ email: { $in: emails } }).lean();
  const nameOf = new Map(users.map((u) => [norm(u.email), u.name]));
  res.json(shares.map((s) => ({
    ...shareOut(s),
    hackathonTitle: titleOf.get(s.hackathonId) || "Deleted hackathon",
    senderName: nameOf.get(s.senderEmail) || s.senderName || s.senderEmail,
    recipients: s.recipientEmails.map((e) => ({ email: e, name: nameOf.get(e) || e })),
  })));
}));

// Download a shared file (sender, recipients, or a moderator of the hackathon).
app.get("/api/file-shares/:id/download", requireAuth, wrap(async (req, res) => {
  const share = validObjectId(req.params.id) ? await FileShare.findById(req.params.id).lean() : null;
  if (!share || !share.fileId) return fail(res, 404, "File not found.");
  const actor = await loadActor(req);
  const me = norm(actor?.email);
  const involved = share.senderEmail === me || share.recipientEmails.includes(me);
  if (!involved) {
    const ctx = await fileShareContext(actor, share.hackathonId);
    if (!ctx.ok || ctx.mode !== "moderator") return fail(res, 403, "This file wasn't shared with you.");
  }
  const f = await MentorFile.findById(share.fileId).lean();
  if (!f) return fail(res, 404, "File not found.");
  const buf = Buffer.from(String(f.data).split(",")[1] || "", "base64");
  if (share.recipientEmails.includes(me)) await FileShare.updateOne({ _id: share._id }, { $addToSet: { downloadedBy: me } });
  res.setHeader("Content-Type", f.mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename="${String(f.name).replace(/[^\w.\- ]+/g, "_")}"`);
  res.setHeader("Content-Length", buf.length);
  res.send(buf);
}));

// Delete a share (its sender, or a moderator).
app.delete("/api/file-shares/:id", requireAuth, wrap(async (req, res) => {
  const share = validObjectId(req.params.id) ? await FileShare.findById(req.params.id).lean() : null;
  if (!share) return res.json({ ok: true });
  const actor = await loadActor(req);
  if (share.senderEmail !== norm(actor?.email)) {
    const ctx = await fileShareContext(actor, share.hackathonId);
    if (!ctx.ok || ctx.mode !== "moderator") return fail(res, 403, "You can only delete files you sent.");
  }
  if (share.fileId) await MentorFile.deleteOne({ _id: share.fileId });
  await FileShare.deleteOne({ _id: share._id });
  res.json({ ok: true });
}));

// ════════════════════════════════════════════════════════════════════════════
//  Member 2 — Mentor history (admin search)
// ════════════════════════════════════════════════════════════════════════════
async function mentorActivity(email) {
  const e = norm(email);
  const [assignments, answered, messages, posts, certs] = await Promise.all([
    MentorAssignment.find({ mentorEmail: e }).lean(),
    Question.find({ answererEmail: e, answererRole: "mentor" }).lean(),
    MentorMessage.find({ mentorEmail: e, published: true }).lean(),
    DiscussionPost.find({ authorEmail: e }).lean().catch(() => []),
    Certificate.find({ recipientEmail: e, role: "mentor" }).lean(),
  ]);
  return { assignments, answered, messages, posts, certs };
}
// List/search mentors by name, email, organization or specialization.
app.get("/api/mentors", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const q = String(req.query.q || "").trim().toLowerCase();
  const mentors = await Users.find({ role: "mentor" }).lean();
  const hits = mentors.filter((u) => !q || [u.name, u.email, u.username, u.organization, ...(u.specializations || [])]
    .some((v) => String(v || "").toLowerCase().includes(q)));
  const rows = [];
  for (const u of hits) {
    const a = await mentorActivity(u.email);
    const hackIds = new Set([...a.assignments.map((x) => x.hackathonId), ...a.answered.map((x) => x.hackathonId), ...a.messages.map((x) => x.hackathonId)]);
    rows.push({
      ...mapUser(u),
      hackathonsCount: hackIds.size,
      currentAssignments: a.assignments.length,
      questionsAnswered: a.answered.filter((x) => x.type !== "mentor_message").length,
      messagesPosted: a.messages.length + a.answered.filter((x) => x.type === "mentor_message").length,
      filesShared: a.messages.reduce((s, m) => s + m.attachments.length, 0),
      lastActive: Math.max(0, ...[...a.answered, ...a.messages, ...a.posts].map((x) => new Date(x.updatedAt || x.createdAt || 0).getTime())) || null,
    });
  }
  rows.sort((x, y) => (y.lastActive || 0) - (x.lastActive || 0) || x.name.localeCompare(y.name));
  res.json(rows);
}));
// One mentor's full participation history.
app.get("/api/mentors/:email/history", requireAuth, requireRole("admin"), wrap(async (req, res) => {
  const u = await Users.findOne({ email: norm(req.params.email), role: "mentor" }).lean();
  if (!u) return fail(res, 404, "Mentor not found.");
  const a = await mentorActivity(u.email);
  const ids = [...new Set([...a.assignments.map((x) => x.hackathonId), ...a.answered.map((x) => x.hackathonId), ...a.messages.map((x) => x.hackathonId), ...a.posts.map((x) => x.hackathonId)])].filter(validObjectId);
  const hacks = await Hackathon.find({ _id: { $in: ids } }).lean();
  const today = todayStr();
  const hackathons = hacks.map((h) => {
    const hid = String(h._id);
    const msgs = a.messages.filter((m) => m.hackathonId === hid);
    return {
      id: hid, title: h.title, startDate: h.startDate, endDate: h.endDate, categories: hackathonCategories(h),
      status: hackathonStatus(h, today), closed: !!h.closed,
      assigned: a.assignments.some((x) => x.hackathonId === hid),
      questionsAnswered: a.answered.filter((q) => q.hackathonId === hid && q.type !== "mentor_message").length,
      messages: msgs.length + a.answered.filter((q) => q.hackathonId === hid && q.type === "mentor_message").length,
      files: msgs.reduce((s, m) => s + m.attachments.length, 0),
      downloads: msgs.reduce((s, m) => s + m.attachments.reduce((t, f) => t + (f.downloads || 0), 0), 0),
      discussionPosts: a.posts.filter((p) => p.hackathonId === hid).length,
      certificate: a.certs.find((c) => c.hackathonId === hid)?.code || null,
    };
  }).sort((x, y) => (y.startDate || "").localeCompare(x.startDate || ""));
  const titleOf = (id) => hacks.find((h) => String(h._id) === id)?.title || "Unknown hackathon";
  const recent = [
    ...a.answered.map((q) => ({ at: q.answeredAt || new Date(q.updatedAt).getTime(), kind: q.type === "mentor_message" ? "Message" : "Answered a question", hackathon: titleOf(q.hackathonId), text: q.type === "mentor_message" ? q.answer : q.question })),
    ...a.messages.map((m) => ({ at: new Date(m.publishedAt || m.createdAt).getTime(), kind: m.attachments.length ? `Shared ${m.attachments.length} file(s)` : "Message", hackathon: titleOf(m.hackathonId), text: m.text || m.attachments.map((f) => f.name).join(", ") })),
    ...a.posts.map((p) => ({ at: new Date(p.createdAt).getTime(), kind: "Discussion post", hackathon: titleOf(p.hackathonId), text: p.message })),
  ].sort((x, y) => y.at - x.at).slice(0, 30);
  res.json({ mentor: mapUser(u), hackathons, recent, certificates: a.certs.length });
}));

// ════════════════════════════════════════════════════════════════════════════
//  Server notifications (pulled into the notification bell)
// ════════════════════════════════════════════════════════════════════════════
app.get("/api/notifications", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  if (!actor) return res.json([]);
  res.json((await Notification.find({ email: norm(actor.email) }).sort({ createdAt: -1 }).limit(50).lean()).map(toClient));
}));
app.post("/api/notifications/read", requireAuth, wrap(async (req, res) => {
  const actor = await loadActor(req);
  if (actor) await Notification.updateMany({ email: norm(actor.email), read: false }, { read: true });
  res.json({ ok: true });
}));

// ---- Ask AI ----
app.post("/api/ask-ai", wrap(async (req, res) => {
  const { question, hackathonTitle, hackathonTheme } = req.body || {};
  const q = (question || "").trim();
  if (!q || q.length > 1000) return res.status(400).json({ error: "Question must be 1-1000 characters." });

  const ctx = (hackathonTitle || hackathonTheme)
    ? `\n\nThe participant is working on the hackathon "${hackathonTitle || "(untitled)"}" with theme "${hackathonTheme || "(no theme)"}".`
    : "";
  const systemPrompt = `You are SmartHack AI, an experienced hackathon mentor. Help participants with practical, encouraging guidance about ideation, team coordination, technical choices, scoping, demos, and pitching. Keep answers concise (4-8 sentences), structured with bullet points when useful, and actionable.${ctx}`;

  const answer = (await callAiText(systemPrompt, q)) || getSmartAnswer(q, hackathonTitle, hackathonTheme);
  res.json({ answer });
}));

// ---- General FAQ Chatbot (M2F1) ----
// Platform-wide assistant, unlike the hackathon-scoped Mentor Q&A above:
// answers questions about how HackHub itself works, for anyone (including
// logged-out visitors), not tied to a specific hackathon.
const FAQ_SYSTEM_PROMPT = `You are the HackHub Assistant, a friendly support chatbot embedded across the HackHub platform (a hackathon management site). Answer questions about how to use HackHub itself: creating an account and choosing a role (participant, mentor, judge, organizer, admin), browsing and joining hackathons (participants can join up to 2 hackathons at a time), submitting a project, how judges score submissions against a shared rubric, the leaderboard, the per-hackathon Mentor Q&A, the open Discussion Board, and leaving event feedback/ratings. Be concise (2-5 sentences), friendly, and specific to HackHub's features. If asked something unrelated to the platform, answer briefly if you can, then offer to help with HackHub questions instead. If you don't know a specific platform detail, say so honestly rather than guessing.`;
const FAQ_FALLBACK_ANSWER = "I'm having trouble reaching the AI service right now. In the meantime: browse hackathons from the Hackathons page, manage your account from Settings, and organizers can find event tools from the Organizer Dashboard. Please try asking again shortly.";

app.post("/api/faq-chat", wrap(async (req, res) => {
  const { message } = req.body || {};
  const m = (message || "").trim();
  if (!m || m.length > 1000) return res.status(400).json({ error: "Message must be 1-1000 characters." });
  const answer = (await callAiText(FAQ_SYSTEM_PROMPT, m)) || FAQ_FALLBACK_ANSWER;
  res.json({ answer });
}));


app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));