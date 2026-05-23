const express = require("express");
const mongoose = require("mongoose");
const http = require("http");
const socketIo = require("socket.io");
const cors = require("cors");
const path = require("path");
const fs = require("fs-extra");
const multer = require("multer");
const { v4: uuidv4 } = require("uuid");

const app = express();
const server = http.createServer(app);
const io = socketIo(server, { cors: { origin: "*" } });
const REGISTRATION_FEE = 500;
const PUBLIC_DIR = path.join(__dirname, "Public");
const UPLOAD_DIR = path.join(PUBLIC_DIR, "uploads");

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(PUBLIC_DIR));
app.use("/uploads", express.static(UPLOAD_DIR));
fs.ensureDirSync(UPLOAD_DIR);

mongoose
  .connect("mongodb://localhost:27017/student_registration")
  .then(() => console.log("MongoDB connected"))
  .catch((err) => console.error("MongoDB error:", err));

// ======================== SCHEMA ========================
const studentSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: { type: String, required: true },
  address: String,
  class: { type: String, required: true },
  graduationYear: { type: Number, default: null },
  currentJob: { type: String, default: "" },
  roll: { type: String, unique: true, sparse: true },
  profileImage: { type: String, default: "" },
  isPaid: { type: Boolean, default: false },
  paymentMethod: { type: String, enum: ["bkash", "nagad", ""], default: "" },
  paymentNumber: { type: String, default: "" },
  transactionId: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },
});
const Student = mongoose.model("Student", studentSchema);

async function buildStats() {
  const total = await Student.countDocuments();
  const paid = await Student.countDocuments({ isPaid: true });
  return { total, paid, totalRevenue: paid * REGISTRATION_FEE };
}

function activity(type, title, detail = "") {
  return { type, title, detail, at: new Date().toISOString() };
}

async function emitPulse(activityItem, studentId = null) {
  const stats = await buildStats();
  io.emit("pulse:update", { stats, activity: activityItem, studentId });
}

io.on("connection", (socket) => {
  socket.emit("connected", { ok: true });
});

// ======================== ADMIN AUTH ========================
const adminTokens = new Map();
const ADMIN_PASSWORD = "admin123";
function requireAdmin(req, res, next) {
  const token = req.headers["x-admin-token"];
  if (!token || !adminTokens.has(token))
    return res.status(401).json({ success: false, message: "Unauthorized" });
  next();
}
app.post("/api/admin/login", (req, res) => {
  if (req.body.password === ADMIN_PASSWORD) {
    const token = uuidv4();
    adminTokens.set(token, true);
    res.json({ success: true, token });
  } else res.status(401).json({ success: false });
});

// ======================== MULTER ========================
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) =>
    cb(null, Date.now() + "-" + Math.round(Math.random() * 1e9) + path.extname(file.originalname)),
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

app.get("/api/public/pulse", async (req, res) => {
  try {
    const stats = await buildStats();
    const recent = await Student.find().sort({ updatedAt: -1, createdAt: -1 }).limit(8);
    const activities = recent.map((student) =>
      activity(
        student.isPaid ? "payment" : "registered",
        student.isPaid ? `${student.name} completed payment` : `${student.name} joined the alumni network`,
        student.isPaid ? `Roll ${student.roll || "assigned"}` : `${student.class}${student.graduationYear ? `, ${student.graduationYear}` : ""}`
      )
    );
    res.json({ success: true, data: { stats, activities } });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

// ======================== STUDENT SELF ROUTES ========================
app.post("/api/students/register", upload.single("profileImage"), async (req, res) => {
  try {
    const existing = await Student.findOne({ email: req.body.email });
    if (existing) return res.status(400).json({ success: false, message: "Email already registered" });
    const student = new Student({
      name: req.body.name,
      email: req.body.email,
      phone: req.body.phone,
      address: req.body.address || "",
      class: req.body.class,
      graduationYear: req.body.graduationYear ? parseInt(req.body.graduationYear) : null,
      currentJob: req.body.currentJob || "",
      profileImage: req.file ? req.file.filename : "",
    });
    await student.save();
    await emitPulse(
      activity("registered", `${student.name} joined the alumni network`, `${student.class}${student.graduationYear ? `, ${student.graduationYear}` : ""}`),
      student._id.toString()
    );
    res.json({ success: true, data: student });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});

app.post("/api/students/login", async (req, res) => {
  const { email } = req.body;
  const student = await Student.findOne({ email });
  if (!student) return res.status(404).json({ success: false, message: "Student not found" });
  const token = Buffer.from(student._id.toString()).toString("base64");
  res.json({ success: true, token, student });
});

app.get("/api/students/me", async (req, res) => {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ success: false });
  try {
    const id = Buffer.from(auth, "base64").toString();
    const student = await Student.findById(id);
    if (!student) return res.status(404).json({ success: false });
    res.json({ success: true, data: student });
  } catch (err) {
    res.status(401).json({ success: false });
  }
});

app.put("/api/students/me", upload.single("profileImage"), async (req, res) => {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ success: false });
  const id = Buffer.from(auth, "base64").toString();
  try {
    const update = {
      name: req.body.name,
      phone: req.body.phone,
      address: req.body.address,
      class: req.body.class,
      graduationYear: req.body.graduationYear ? parseInt(req.body.graduationYear) : null,
      currentJob: req.body.currentJob || "",
      updatedAt: Date.now(),
    };
    if (req.file) update.profileImage = req.file.filename;
    const student = await Student.findByIdAndUpdate(id, update, { new: true });
    await emitPulse(
      activity("updated", `${student.name} updated their profile`, student.currentJob || student.class),
      student._id.toString()
    );
    res.json({ success: true, data: student });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});

// Payment with SMS simulation
app.post("/api/students/payment", async (req, res) => {
  const auth = req.headers.authorization;
  if (!auth) return res.status(401).json({ success: false });
  const id = Buffer.from(auth, "base64").toString();
  const { paymentMethod, phoneNumber, transactionId } = req.body;
  if (!paymentMethod || !phoneNumber || !transactionId) {
    return res.status(400).json({ success: false, message: "All payment fields required" });
  }
  const student = await Student.findById(id);
  if (!student) return res.status(404).json({ success: false });
  if (student.isPaid) return res.status(400).json({ success: false, message: "Already paid" });

  student.isPaid = true;
  student.paymentMethod = paymentMethod;
  student.paymentNumber = phoneNumber;
  student.transactionId = transactionId;
  student.roll = "ROLL-" + Date.now() + Math.floor(Math.random() * 1000);
  await student.save();

  const smsText = `Registration Successful! Dear ${student.name}, your payment of BDT ${REGISTRATION_FEE} via ${paymentMethod} is confirmed. Your Roll: ${student.roll}. Thank you! - Alumni Management`;
  console.log(`\nSMS to ${student.phone}: ${smsText}\n`);
  await emitPulse(
    activity("payment", `${student.name} completed payment`, `Roll ${student.roll} generated`),
    student._id.toString()
  );

  res.json({ success: true, message: "Payment successful! Roll generated. SMS sent to your mobile.", roll: student.roll });
});

// ======================== ADMIN FULL CRUD ========================
app.get("/api/admin/students", requireAdmin, async (req, res) => {
  const students = await Student.find().sort({ createdAt: -1 });
  res.json({ success: true, data: students });
});
app.get("/api/admin/students/:id", requireAdmin, async (req, res) => {
  try {
    const student = await Student.findById(req.params.id);
    if (!student) return res.status(404).json({ success: false });
    res.json({ success: true, data: student });
  } catch (err) {
    res.status(500).json({ success: false });
  }
});
app.post("/api/admin/students", requireAdmin, upload.single("profileImage"), async (req, res) => {
  try {
    const existing = await Student.findOne({ email: req.body.email });
    if (existing) return res.status(400).json({ success: false, message: "Email exists" });
    const student = new Student({
      name: req.body.name,
      email: req.body.email,
      phone: req.body.phone,
      address: req.body.address || "",
      class: req.body.class,
      graduationYear: req.body.graduationYear ? parseInt(req.body.graduationYear) : null,
      currentJob: req.body.currentJob || "",
      roll: req.body.roll || "",
      isPaid: req.body.isPaid === "true" || req.body.isPaid === true,
      profileImage: req.file ? req.file.filename : "",
    });
    await student.save();
    await emitPulse(
      activity("admin", `${student.name} was added by admin`, student.isPaid ? "Marked paid" : "Awaiting payment"),
      student._id.toString()
    );
    res.json({ success: true, data: student });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
app.put("/api/admin/students/:id", requireAdmin, upload.single("profileImage"), async (req, res) => {
  try {
    const update = {
      name: req.body.name,
      email: req.body.email,
      phone: req.body.phone,
      address: req.body.address,
      class: req.body.class,
      graduationYear: req.body.graduationYear ? parseInt(req.body.graduationYear) : null,
      currentJob: req.body.currentJob || "",
      roll: req.body.roll,
      isPaid: req.body.isPaid === "true" || req.body.isPaid === true,
      updatedAt: Date.now(),
    };
    if (req.file) update.profileImage = req.file.filename;
    const student = await Student.findByIdAndUpdate(req.params.id, update, { new: true });
    await emitPulse(
      activity("updated", `${student.name} was updated by admin`, student.isPaid ? "Paid member" : "Payment pending"),
      student._id.toString()
    );
    res.json({ success: true, data: student });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
app.delete("/api/admin/students/:id", requireAdmin, async (req, res) => {
  const student = await Student.findByIdAndDelete(req.params.id);
  if (student) {
    await emitPulse(activity("deleted", `${student.name} was removed`, "Admin deleted the profile"), student._id.toString());
  }
  res.json({ success: true });
});

app.get("/api/stats", requireAdmin, async (req, res) => {
  const stats = await buildStats();
  res.json({ success: true, data: stats });
});

// Serve frontend (catch-all)
app.get("*", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

const PORT = 3000;
server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Admin password: ${ADMIN_PASSWORD}`);
});
