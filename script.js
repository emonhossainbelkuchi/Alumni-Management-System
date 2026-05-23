const REGISTRATION_FEE = 500;
const socket = io();

const state = {
  studentToken: null,
  studentData: null,
  adminToken: localStorage.getItem("adminToken") || null,
  currentAdminList: "all",
  allStudentsData: [],
  activities: [],
};

async function apiCall(url, options = {}) {
  try {
    const headers = { ...(options.headers || {}) };
    if (state.studentToken && !url.includes("/login") && !url.includes("/register")) {
      headers.authorization = state.studentToken;
    }
    if (state.adminToken && (url.includes("/admin") || url.includes("/stats"))) {
      headers["x-admin-token"] = state.adminToken;
    }
    const res = await fetch(url, { ...options, headers });
    const data = await res.json();
    if (!res.ok) return { success: false, message: data.message || "Request failed" };
    return data;
  } catch (err) {
    showToast("Network error. Check server connection.");
    return { success: false };
  }
}

function showToast(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 3000);
}

function showView(view) {
  document.querySelectorAll(".view").forEach((item) => item.classList.remove("active"));
  document.getElementById("studentDashboard").classList.remove("active");

  if (view === "admin") {
    if (!state.adminToken) {
      showLoginModal();
      updateActiveNav("admin");
      return;
    }
    document.getElementById("view-admin").classList.add("active");
    updateActiveNav("admin");
    loadAdminData();
    return;
  }

  if (view === "studentDashboard") {
    document.getElementById("studentDashboard").classList.add("active");
    updateActiveNav("login");
    return;
  }

  document.getElementById(`view-${view}`).classList.add("active");
  updateActiveNav(view);
}

function updateActiveNav(activeView) {
  document.querySelectorAll(".nav-link").forEach((link) => {
    link.classList.toggle("active", link.dataset.view === activeView);
  });
}

function showLoginModal() {
  document.getElementById("loginModal").classList.add("open");
}

function closeLoginModal() {
  document.getElementById("loginModal").classList.remove("open");
}

async function adminLogin() {
  const password = document.getElementById("adminPwd").value.trim();
  const res = await fetch("/api/admin/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  });
  const data = await res.json();
  if (!data.success) return showToast("Wrong admin password");
  state.adminToken = data.token;
  localStorage.setItem("adminToken", data.token);
  closeLoginModal();
  showView("admin");
  showToast("Admin connected");
}

function adminLogout() {
  state.adminToken = null;
  localStorage.removeItem("adminToken");
  showView("home");
  showToast("Admin logged out");
}

async function registerStudent() {
  const formData = new FormData();
  const requiredFields = [
    ["name", "regName"],
    ["email", "regEmail"],
    ["phone", "regPhone"],
    ["class", "regClass"],
  ];

  for (const [field, id] of requiredFields) {
    const value = document.getElementById(id).value.trim();
    if (!value) return showToast("Please complete all required fields");
    formData.append(field, value);
  }

  formData.append("address", document.getElementById("regAddress").value.trim());
  formData.append("graduationYear", document.getElementById("regYear").value);
  formData.append("currentJob", document.getElementById("regJob").value.trim());
  const file = document.getElementById("regImage").files[0];
  if (file) formData.append("profileImage", file);

  const res = await fetch("/api/students/register", { method: "POST", body: formData });
  const data = await res.json();
  if (!data.success) return showToast(data.message || "Registration failed");

  document.getElementById("registerForm").reset();
  showToast("Registration successful. Please login.");
  showView("login");
}

async function studentLogin() {
  const email = document.getElementById("loginEmail").value.trim();
  if (!email) return showToast("Enter your email");
  const res = await apiCall("/api/students/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!res.success) return showToast(res.message || "Student not found");
  state.studentToken = res.token;
  state.studentData = res.student;
  await loadStudentDashboard();
}

async function loadStudentDashboard() {
  const res = await apiCall("/api/students/me");
  if (!res.success) {
    showToast("Session expired");
    logoutStudent();
    return;
  }
  state.studentData = res.data;
  renderStudentProfile();
  showView("studentDashboard");
}

function renderStudentProfile() {
  const s = state.studentData;
  const image = s.profileImage ? `/uploads/${s.profileImage}` : defaultAvatar(s.name);
  document.getElementById("studentProfile").innerHTML = `
    <article class="profile-card">
      <div class="profile-head">
        <img src="${image}" alt="${escapeHtml(s.name)} profile">
        <div>
          <h2>${escapeHtml(s.name)}</h2>
          <span class="badge ${s.isPaid ? "paid" : "pending"}">${s.isPaid ? "Paid member" : "Payment pending"}</span>
        </div>
      </div>
      <div class="profile-meta">
        ${meta("Email", s.email)}
        ${meta("Phone", s.phone)}
        ${meta("Address", s.address || "Not added")}
        ${meta("Class", s.class)}
        ${meta("Passing Year", s.graduationYear || "Not added")}
        ${meta("Current Job", s.currentJob || "Not added")}
        ${meta("Roll", s.roll || "Generated after payment")}
        ${meta("Last Updated", formatDate(s.updatedAt || s.createdAt))}
      </div>
      <div class="button-row" style="margin-top: 18px;">
        <button class="btn-outline" onclick="openEditProfileModal()"><i class="fa-solid fa-pen"></i> Edit Profile</button>
      </div>
    </article>`;

  document.getElementById("paymentSection").innerHTML = s.isPaid
    ? `<article class="payment-card"><p class="eyebrow">Payment complete</p><h2>Roll ${escapeHtml(s.roll || "assigned")}</h2><p class="hero-text">Your registration fee is confirmed. The admin dashboard has already synced this payment.</p></article>`
    : `<article class="payment-card"><p class="eyebrow">Action needed</p><h2>Pay BDT ${REGISTRATION_FEE}</h2><p class="hero-text">Confirm your bKash or Nagad payment to generate a roll instantly.</p><button class="btn-primary full" onclick="openPaymentModal()"><i class="fa-solid fa-money-check-dollar"></i> Pay Now</button></article>`;
}

function meta(label, value) {
  return `<div><span>${label}</span><strong>${escapeHtml(String(value))}</strong></div>`;
}

function openEditProfileModal() {
  const s = state.studentData;
  document.getElementById("editName").value = s.name;
  document.getElementById("editPhone").value = s.phone;
  document.getElementById("editAddress").value = s.address || "";
  document.getElementById("editClass").value = s.class;
  document.getElementById("editYear").value = s.graduationYear || "";
  document.getElementById("editJob").value = s.currentJob || "";
  document.getElementById("editProfileModal").classList.add("open");
}

function closeEditProfileModal() {
  document.getElementById("editProfileModal").classList.remove("open");
}

async function updateProfile() {
  const formData = new FormData();
  formData.append("name", document.getElementById("editName").value.trim());
  formData.append("phone", document.getElementById("editPhone").value.trim());
  formData.append("address", document.getElementById("editAddress").value.trim());
  formData.append("class", document.getElementById("editClass").value.trim());
  formData.append("graduationYear", document.getElementById("editYear").value);
  formData.append("currentJob", document.getElementById("editJob").value.trim());
  const file = document.getElementById("editImage").files[0];
  if (file) formData.append("profileImage", file);
  const res = await apiCall("/api/students/me", { method: "PUT", body: formData });
  if (!res.success) return showToast("Update failed");
  closeEditProfileModal();
  await loadStudentDashboard();
  showToast("Profile updated in realtime");
}

function openPaymentModal() {
  document.getElementById("paymentModal").classList.add("open");
}

function closePaymentModal() {
  document.getElementById("paymentModal").classList.remove("open");
}

async function submitPayment() {
  const method = document.getElementById("payMethod").value;
  const number = document.getElementById("payNumber").value.trim();
  const txId = document.getElementById("transactionId").value.trim();
  if (!number || !txId) return showToast("Fill payment number and transaction ID");
  const res = await apiCall("/api/students/payment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paymentMethod: method, phoneNumber: number, transactionId: txId }),
  });
  if (!res.success) return showToast(res.message || "Payment failed");
  closePaymentModal();
  await loadStudentDashboard();
  showToast(`Payment confirmed. Roll: ${res.roll}`);
}

function logoutStudent() {
  state.studentToken = null;
  state.studentData = null;
  showView("login");
}

async function loadAdminData() {
  const [statsRes, studentsRes] = await Promise.all([
    apiCall("/api/stats"),
    apiCall("/api/admin/students"),
  ]);
  if (statsRes.success) renderAdminStats(statsRes.data);
  if (studentsRes.success) {
    state.allStudentsData = studentsRes.data;
    renderCurrentList();
  } else if (studentsRes.message === "Unauthorized") {
    adminLogout();
  }
}

function renderAdminStats(stats) {
  const unpaid = Math.max((stats.total || 0) - (stats.paid || 0), 0);
  document.getElementById("adminStats").innerHTML = `
    <article class="stat-card"><span>Total Alumni</span><strong>${stats.total || 0}</strong></article>
    <article class="stat-card"><span>Paid Members</span><strong>${stats.paid || 0}</strong></article>
    <article class="stat-card"><span>Pending Payment</span><strong>${unpaid}</strong></article>
    <article class="stat-card"><span>Revenue</span><strong>${money(stats.totalRevenue || 0)}</strong></article>
    <article class="stat-card"><span>Conversion</span><strong>${stats.total ? Math.round((stats.paid / stats.total) * 100) : 0}%</strong></article>
    <article class="stat-card"><span>Realtime Mode</span><strong>On</strong></article>`;
}

function showAdminList(type) {
  state.currentAdminList = type;
  document.getElementById("btnAllStudents").classList.toggle("active", type === "all");
  document.getElementById("btnPaymentList").classList.toggle("active", type === "paid");
  renderCurrentList();
}

function renderCurrentList() {
  const container = document.getElementById("adminListContainer");
  if (!container) return;

  const query = document.getElementById("adminSearch")?.value.trim().toLowerCase() || "";
  let filtered = state.currentAdminList === "all"
    ? state.allStudentsData
    : state.allStudentsData.filter((student) => student.isPaid);

  if (query) {
    filtered = filtered.filter((s) => [s.name, s.email, s.phone, s.class, s.currentJob, s.roll]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(query)));
  }

  if (!filtered.length) {
    container.innerHTML = `<div class="profile-card">No alumni matched this view.</div>`;
    return;
  }

  const headers = state.currentAdminList === "all"
    ? ["Photo", "Name", "Email", "Class", "Year", "Job", "Roll", "Paid", "Actions"]
    : ["Photo", "Name", "Email", "Class", "Roll", "Method", "Transaction", "Amount", "Actions"];

  const rows = filtered.map((s) => state.currentAdminList === "all" ? renderStudentRow(s) : renderPaymentRow(s)).join("");
  container.innerHTML = `
    <table class="data-table">
      <thead><tr>${headers.map((item) => `<th>${item}</th>`).join("")}</tr></thead>
      <tbody>${rows}</tbody>
    </table>`;
}

function renderStudentRow(s) {
  return `<tr>
    <td>${avatarCell(s)}</td>
    <td><strong>${escapeHtml(s.name)}</strong></td>
    <td>${escapeHtml(s.email)}</td>
    <td>${escapeHtml(s.class)}</td>
    <td>${s.graduationYear || "-"}</td>
    <td>${escapeHtml(s.currentJob || "-")}</td>
    <td>${escapeHtml(s.roll || "-")}</td>
    <td><span class="badge ${s.isPaid ? "paid" : "pending"}">${s.isPaid ? "Paid" : "Pending"}</span></td>
    <td>${rowActions(s._id)}</td>
  </tr>`;
}

function renderPaymentRow(s) {
  return `<tr>
    <td>${avatarCell(s)}</td>
    <td><strong>${escapeHtml(s.name)}</strong></td>
    <td>${escapeHtml(s.email)}</td>
    <td>${escapeHtml(s.class)}</td>
    <td>${escapeHtml(s.roll || "-")}</td>
    <td>${escapeHtml((s.paymentMethod || "-").toUpperCase())}</td>
    <td>${escapeHtml(s.transactionId || "-")}</td>
    <td>${money(REGISTRATION_FEE)}</td>
    <td>${rowActions(s._id)}</td>
  </tr>`;
}

function avatarCell(s) {
  const image = s.profileImage ? `/uploads/${s.profileImage}` : defaultAvatar(s.name);
  return `<img src="${image}" class="student-avatar" alt="${escapeHtml(s.name)}">`;
}

function rowActions(id) {
  return `<div class="table-actions">
    <button class="icon-btn" title="Edit" onclick="editStudent('${id}')"><i class="fa-solid fa-pen"></i></button>
    <button class="icon-btn" title="Delete" onclick="deleteStudent('${id}')"><i class="fa-solid fa-trash"></i></button>
  </div>`;
}

function openAddStudentModal() {
  document.getElementById("adminModalTitle").textContent = "Add Student";
  document.getElementById("adminStudentId").value = "";
  ["adminName", "adminEmail", "adminPhone", "adminAddress", "adminClass", "adminYear", "adminJob", "adminRoll"].forEach((id) => {
    document.getElementById(id).value = "";
  });
  document.getElementById("adminIsPaid").checked = false;
  document.getElementById("adminImage").value = "";
  document.getElementById("adminStudentModal").classList.add("open");
}

function closeAdminStudentModal() {
  document.getElementById("adminStudentModal").classList.remove("open");
}

async function editStudent(id) {
  const res = await apiCall(`/api/admin/students/${id}`);
  if (!res.success) return showToast("Could not load student");
  const s = res.data;
  document.getElementById("adminModalTitle").textContent = "Edit Student";
  document.getElementById("adminStudentId").value = s._id;
  document.getElementById("adminName").value = s.name;
  document.getElementById("adminEmail").value = s.email;
  document.getElementById("adminPhone").value = s.phone;
  document.getElementById("adminAddress").value = s.address || "";
  document.getElementById("adminClass").value = s.class;
  document.getElementById("adminYear").value = s.graduationYear || "";
  document.getElementById("adminJob").value = s.currentJob || "";
  document.getElementById("adminRoll").value = s.roll || "";
  document.getElementById("adminIsPaid").checked = Boolean(s.isPaid);
  document.getElementById("adminStudentModal").classList.add("open");
}

async function submitAdminStudent() {
  const id = document.getElementById("adminStudentId").value;
  const formData = new FormData();
  formData.append("name", document.getElementById("adminName").value.trim());
  formData.append("email", document.getElementById("adminEmail").value.trim());
  formData.append("phone", document.getElementById("adminPhone").value.trim());
  formData.append("address", document.getElementById("adminAddress").value.trim());
  formData.append("class", document.getElementById("adminClass").value.trim());
  formData.append("graduationYear", document.getElementById("adminYear").value);
  formData.append("currentJob", document.getElementById("adminJob").value.trim());
  formData.append("roll", document.getElementById("adminRoll").value.trim());
  formData.append("isPaid", document.getElementById("adminIsPaid").checked);
  const file = document.getElementById("adminImage").files[0];
  if (file) formData.append("profileImage", file);

  const res = await fetch(id ? `/api/admin/students/${id}` : "/api/admin/students", {
    method: id ? "PUT" : "POST",
    body: formData,
    headers: { "x-admin-token": state.adminToken },
  });
  const data = await res.json();
  if (!data.success) return showToast(data.message || "Save failed");
  closeAdminStudentModal();
  await loadAdminData();
  showToast(id ? "Student updated" : "Student added");
}

async function deleteStudent(id) {
  if (!confirm("Delete this alumni profile permanently?")) return;
  const res = await apiCall(`/api/admin/students/${id}`, { method: "DELETE" });
  if (!res.success) return showToast("Delete failed");
  state.allStudentsData = state.allStudentsData.filter((s) => s._id !== id);
  renderCurrentList();
  showToast("Student deleted");
}

async function loadPublicPulse() {
  const res = await apiCall("/api/public/pulse");
  if (!res.success) return;
  renderPublicStats(res.data.stats);
  state.activities = res.data.activities || [];
  renderActivityFeed();
}

function renderPublicStats(stats = {}) {
  const total = stats.total || 0;
  const paid = stats.paid || 0;
  const revenue = stats.totalRevenue || 0;
  document.getElementById("publicStats").innerHTML = `
    <article class="metric-card"><span>Total Alumni</span><strong>${total}</strong></article>
    <article class="metric-card"><span>Paid Members</span><strong>${paid}</strong></article>
    <article class="metric-card"><span>Revenue</span><strong>${money(revenue)}</strong></article>`;
  document.getElementById("lastSync").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function addActivity(activity) {
  if (!activity) return;
  state.activities = [activity, ...state.activities].slice(0, 12);
  renderActivityFeed();
}

function renderActivityFeed() {
  const feed = document.getElementById("activityFeed");
  const count = document.getElementById("activityCount");
  count.textContent = state.activities.length ? `${state.activities.length} latest updates` : "Waiting for updates";
  feed.innerHTML = state.activities.length
    ? state.activities.map(renderActivity).join("")
    : `<div class="activity-item"><span class="activity-icon"><i class="fa-solid fa-signal"></i></span><div><strong>Realtime feed is ready</strong><span>New registrations and payments will appear here instantly.</span></div><span class="activity-time">Now</span></div>`;
}

function renderActivity(item) {
  return `<div class="activity-item">
    <span class="activity-icon"><i class="fa-solid ${activityIcon(item.type)}"></i></span>
    <div><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.detail || "")}</span></div>
    <span class="activity-time">${relativeTime(item.at)}</span>
  </div>`;
}

function activityIcon(type) {
  return {
    registered: "fa-user-plus",
    payment: "fa-money-check-dollar",
    updated: "fa-pen",
    deleted: "fa-trash",
    admin: "fa-shield-halved",
  }[type] || "fa-bolt";
}

socket.on("connect", () => {
  const status = document.getElementById("connectionStatus");
  status.classList.add("online");
  status.lastChild.textContent = " Live";
});

socket.on("disconnect", () => {
  const status = document.getElementById("connectionStatus");
  status.classList.remove("online");
  status.lastChild.textContent = " Reconnecting";
});

socket.on("pulse:update", (payload) => {
  renderPublicStats(payload.stats);
  if (payload.activity) addActivity(payload.activity);
  if (state.adminToken && document.getElementById("view-admin").classList.contains("active")) {
    loadAdminData();
  }
  if (state.studentToken && state.studentData && payload.studentId === state.studentData._id) {
    loadStudentDashboard();
  }
});

const galleryImages = [
  "https://images.unsplash.com/photo-1541339907198-e08756dedf3f?auto=format&fit=crop&w=1400&q=80",
  "https://images.unsplash.com/photo-1523580846011-d3a5bc25702b?auto=format&fit=crop&w=1400&q=80",
  "https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=1400&q=80",
  "https://media.istockphoto.com/id/474306176/photo/yale-university-graduation-ceremonies.jpg?s=612x612&w=0&k=20&c=W9yb72ka-iApvw-TO7QAmdPfS58KjLpyLFJwf_7Dr4o=",
  "https://cdn.create.vista.com/api/media/small/812233150/stock-photo-proud-young-woman-embodies-achievement-her-graduation-gown-cap-while",
  "https://t4.ftcdn.net/jpg/19/96/23/37/240_F_1996233751_SPWpU3imbKYGytSfkTgDuBKW6KI6zRLU.jpg",
  "https://www.babson.edu/media/babson/assets/about-babson/alumni-header.jpg",
  "https://as1.ftcdn.net/v2/jpg/12/90/81/42/1000_F_1290814256_X9fk299YYtYpG6PROWpQZmqqKEyGP23P.jpg"
];
let currentIndex = 0;
let autoInterval;

function buildCarousel() {
  const track = document.getElementById("carouselTrack");
  const dots = document.getElementById("dotsContainer");
  track.innerHTML = "";
  dots.innerHTML = "";
  galleryImages.forEach((src, index) => {
    const slide = document.createElement("div");
    slide.className = "carousel-slide";
    slide.innerHTML = `<img src="${src}" alt="Campus moment ${index + 1}">`;
    track.appendChild(slide);
    const dot = document.createElement("button");
    dot.className = "dot";
    dot.setAttribute("aria-label", `Go to slide ${index + 1}`);
    dot.addEventListener("click", () => goToSlide(index));
    dots.appendChild(dot);
  });
  updateCarousel();
  startAutoPlay();
}

function updateCarousel() {
  document.getElementById("carouselTrack").style.transform = `translateX(-${currentIndex * 100}%)`;
  document.querySelectorAll(".dot").forEach((dot, index) => dot.classList.toggle("active-dot", index === currentIndex));
}

function goToSlide(index) {
  currentIndex = (index + galleryImages.length) % galleryImages.length;
  updateCarousel();
  startAutoPlay();
}

function nextSlide() {
  goToSlide(currentIndex + 1);
}

function prevSlide() {
  goToSlide(currentIndex - 1);
}

function startAutoPlay() {
  clearInterval(autoInterval);
  autoInterval = setInterval(nextSlide, 4200);
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#039;",
  }[char]));
}

function money(value) {
  return `BDT ${Number(value || 0).toLocaleString()}`;
}

function formatDate(value) {
  if (!value) return "Not available";
  return new Date(value).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });
}

function relativeTime(value) {
  if (!value) return "Now";
  const diff = Math.max(0, Date.now() - new Date(value).getTime());
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return formatDate(value);
}

function defaultAvatar(name = "Alumni") {
  const initials = String(name).split(" ").map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "AN";
  return `https://ui-avatars.com/api/?name=${encodeURIComponent(initials)}&background=22c55e&color=07130d&bold=true`;
}

document.addEventListener("DOMContentLoaded", () => {
  buildCarousel();
  loadPublicPulse();
  document.getElementById("prevBtn").addEventListener("click", prevSlide);
  document.getElementById("nextBtn").addEventListener("click", nextSlide);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") document.querySelectorAll(".modal.open").forEach((modal) => modal.classList.remove("open"));
  });
});
