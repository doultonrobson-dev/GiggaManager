import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInAnonymously,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  addDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

// YOUR FIREBASE CONFIG
const firebaseConfig = {
  apiKey: "AIzaSyBBayv1WeOc78rS4tMMZqKUfnZBGoGBXas",
  authDomain: "gigamanager-b4cf0.firebaseapp.com",
  projectId: "gigamanager-b4cf0",
  storageBucket: "gigamanager-b4cf0.firebasestorage.app",
  messagingSenderId: "81274216723",
  appId: "1:81274216723:web:3362c733aa2620dcb43ae6",
  measurementId: "G-T8ST9ZYC6Z"
};

const BAND_EMAILS = {
  "doultonrobson@gmail.com": { name: "Doulton Gill", short: "Doulton", soloAct: "Doulton Gill" },
  "dannyrobson@gmail.com": { name: "Danny Shade", short: "Danny", soloAct: "Danny Shade" }
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

// APP STATE
let currentUser = null;
let isBand = false;
let bandIdentity = null;
let isSigningIn = false;
let viewDate = new Date();
let publicEvents = [];
let privateGigs = [];
let inquiries = [];
let venues = [];
let logos = [];
let myProfile = {};
let selectedMenuDate = "";
let appSettings = {
  bizName: "The Shades Live Music & Production",
  phone: "084 769 8630",
  email: "doultonrobson@gmail.com",
  bank: "Capitec Savings",
  accHolder: "DG Robson",
  accNum: "16295 12549",
  fuelRate: 3.2,
  terms: ""
};

let unsubPrivate = null;
let unsubInquiries = null;
let unsubVenues = null;
let unsubLogos = null;
let unsubComments = null;
let unsubProfile = null;

// DOM HELPERS
const $ = (id) => document.getElementById(id);
const fmtZAR = (n) => "R " + Number(n || 0).toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const todayISO = () => new Date().toISOString().split("T")[0];

// AUTH FLOW
$("btnGoogleLogin").addEventListener("click", async () => {
  if (isSigningIn) return;
  isSigningIn = true;
  const btn = $("btnGoogleLogin");
  const originalText = btn.textContent;
  btn.textContent = "Signing in...";
  btn.disabled = true;

  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code !== "auth/popup-closed-by-user") {
      alert("Sign-in failed: " + err.message);
    }
  } finally {
    isSigningIn = false;
    btn.textContent = originalText;
    btn.disabled = false;
  }
});

$("btnLogout").addEventListener("click", () => signOut(auth));

// CLICKABLE PROFILE PILL
$("userRoleBadge").addEventListener("click", () => {
  if (!isBand) return;
  openProfileModal();
});

function openProfileModal() {
  $("profAvatar").src = currentUser?.photoURL || "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' fill='%230f172a'/%3E%3Ctext x='32' y='41' font-family='sans-serif' font-size='26' fill='%23f59e0b' text-anchor='middle'%3E%E2%99%AA%3C/text%3E%3C/svg%3E";
  $("profDisplayName").textContent = myProfile.stageName || bandIdentity.name;
  $("profEmail").textContent = currentUser?.email || "";
  $("profStageName").value = myProfile.stageName || bandIdentity.name;
  $("profPhone").value = myProfile.phone || "";
  $("profArea").value = myProfile.area || "";
  $("profFuelRate").value = myProfile.fuelRate ?? appSettings.fuelRate ?? 3.2;
  $("profBio").value = myProfile.bio || "";
  $("profileModal").classList.remove("hidden");
}

$("profileForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    stageName: $("profStageName").value.trim() || bandIdentity.name,
    phone: $("profPhone").value.trim(),
    area: $("profArea").value.trim(),
    fuelRate: Number($("profFuelRate").value || 3.2),
    bio: $("profBio").value.trim(),
    email: currentUser.email,
    updatedAt: new Date().toLocaleString("en-ZA")
  };
  await setDoc(doc(db, "profiles", currentUser.email), payload, { merge: true });
  alert("Profile saved!");
});

$("btnJumpBrandSettings").addEventListener("click", () => {
  $("profileModal").classList.add("hidden");
  switchTab("brandTab");
});

onAuthStateChanged(auth, async (user) => {
  if (!user && !isSigningIn) {
    try { await signInAnonymously(auth); } catch (e) {}
    return;
  }
  if (!user) return;

  currentUser = user;
  const email = (user.email || "").toLowerCase();
  bandIdentity = BAND_EMAILS[email] || null;
  isBand = Boolean(bandIdentity);

  updateUIForRole();
  listenPublicSchedule();

  if (isBand) {
    listenBandData();
  } else {
    cleanupBandListeners();
  }
});

function updateUIForRole() {
  const badge = $("userRoleBadge");
  if (isBand) {
    badge.textContent = myProfile.stageName || bandIdentity.name;
    badge.className = "role-pill band";
    badge.title = "Click to open Profile, Password Management & Gig Guide";
    $("btnGoogleLogin").classList.add("hidden");
    $("btnLogout").classList.remove("hidden");
    $("bandNav").classList.remove("hidden");
    $("guestBanner").classList.add("hidden");
    $("btnNewGigCal").classList.remove("hidden");
  } else {
    badge.textContent = "Guest View";
    badge.className = "role-pill guest";
    badge.title = "";
    $("btnGoogleLogin").classList.remove("hidden");
    $("btnLogout").classList.add("hidden");
    $("bandNav").classList.add("hidden");
    $("guestBanner").classList.remove("hidden");
    $("btnNewGigCal").classList.add("hidden");
    switchTab("calendarTab");
  }
}

function cleanupBandListeners() {
  [unsubPrivate, unsubInquiries, unsubVenues, unsubLogos, unsubProfile].forEach((u) => u && u());
  privateGigs = [];
  inquiries = [];
  myProfile = {};
  $("bandAlertBar").classList.add("hidden");
}

// NAVIGATION TABS
document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});

function switchTab(tabId) {
  document.querySelectorAll(".nav-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === tabId));
  document.querySelectorAll(".tab-panel").forEach((p) => {
    p.classList.toggle("active", p.id === tabId);
    p.classList.toggle("hidden", p.id !== tabId);
  });
}

// MODAL CLOSE
document.querySelectorAll("[data-close]").forEach((btn) => {
  btn.addEventListener("click", () => $(btn.dataset.close).classList.add("hidden"));
});

// REALTIME LISTENERS
function listenPublicSchedule() {
  onSnapshot(collection(db, "public_schedule"), (snap) => {
    publicEvents = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderCalendar();
  });
}

function listenBandData() {
  unsubProfile = onSnapshot(doc(db, "profiles", currentUser.email), (snap) => {
    if (snap.exists()) {
      myProfile = snap.data();
      if (isBand) $("userRoleBadge").textContent = myProfile.stageName || bandIdentity.name;
    }
  });

  unsubPrivate = onSnapshot(query(collection(db, "gigs"), orderBy("date", "asc")), (snap) => {
    privateGigs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderCalendar();
    renderPipeline();
    updateAlerts();
  });

  unsubInquiries = onSnapshot(query(collection(db, "inquiries"), orderBy("createdAt", "desc")), (snap) => {
    inquiries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderInquiries();
    updateAlerts();
  });

  unsubVenues = onSnapshot(collection(db, "venues"), orderBy("name", "asc"), (snap) => {
    venues = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderVenues();
  });

  unsubLogos = onSnapshot(collection(db, "logos"), (snap) => {
    logos = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderLogoGallery();
  });

  onSnapshot(doc(db, "settings", "general"), (snap) => {
    if (snap.exists()) {
      appSettings = { ...appSettings, ...snap.data() };
      populateSettingsForm();
    }
  });
}

function updateAlerts() {
  if (!isBand) return;
  const today = todayISO();
  const dueFollowUps = privateGigs.filter(
    (g) => g.followUpDate && g.followUpDate <= today && !["Booked", "Completed", "Cancelled"].includes(g.status)
  );
  const newInqs = inquiries.filter((i) => i.status !== "Handled");

  const fBadge = $("followupBadge");
  fBadge.textContent = dueFollowUps.length;
  fBadge.classList.toggle("hidden", dueFollowUps.length === 0);

  const iBadge = $("inquiryBadge");
  iBadge.textContent = newInqs.length;
  iBadge.classList.toggle("hidden", newInqs.length === 0);

  const alertBar = $("bandAlertBar");
  const msgs = [];
  if (newInqs.length > 0) msgs.push(`${newInqs.length} new guest booking inquir${newInqs.length > 1 ? "ies" : "y"}`);
  if (dueFollowUps.length > 0) msgs.push(`${dueFollowUps.length} client follow-up${dueFollowUps.length > 1 ? "s" : ""} due today/overdue`);

  if (msgs.length > 0) {
    alertBar.textContent = "Attention: " + msgs.join(" • ");
    alertBar.classList.remove("hidden");
  } else {
    alertBar.classList.add("hidden");
  }
}

// CALENDAR RENDERING
$("prevMonth").addEventListener("click", () => { viewDate.setMonth(viewDate.getMonth() - 1); renderCalendar(); });
$("nextMonth").addEventListener("click", () => { viewDate.setMonth(viewDate.getMonth() + 1); renderCalendar(); });
$("actFilter").addEventListener("change", renderCalendar);

function getActClass(act) {
  if (act === "The Shades") return "pill-shades";
  if (act === "Doulton Gill") return "pill-doulton";
  if (act === "Danny Shade") return "pill-danny";
  return "pill-blocked";
}

function renderCalendar() {
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  $("currentMonthLabel").textContent = viewDate.toLocaleDateString("en-ZA", { month: "long", year: "numeric" });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const filterAct = $("actFilter").value;
  const source = isBand ? privateGigs.filter((g) => g.status !== "Cancelled") : publicEvents;
  const today = todayISO();

  const grid = $("calendarGrid");
  grid.innerHTML = "";

  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement("div");
    empty.className = "cal-cell empty";
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const cell = document.createElement("div");
    cell.className = "cal-cell" + (iso === today ? " today" : "");
    cell.innerHTML = `<div class="cal-day-num">${d}</div>`;

    const dayEvents = source.filter((ev) => ev.date === iso && (filterAct === "ALL" || ev.act === filterAct));
    dayEvents.forEach((ev) => {
      const pill = document.createElement("div");
      pill.className = `cal-event-pill ${getActClass(ev.act)}`;
      const label = isBand
        ? `${ev.act === "The Shades" ? "Shades" : ev.act.split(" ")[0]}: ${ev.venue || ev.status}`
        : `${ev.act}: ${ev.venue || ev.area || "Booked"}`;
      pill.textContent = label;
      pill.addEventListener("click", (e) => {
        e.stopPropagation();
        if (isBand) openGigModal(ev);
        else openDateMenu(iso);
      });
      cell.appendChild(pill);
    });

    cell.addEventListener("click", () => openDateMenu(iso));
    grid.appendChild(cell);
  }
}

// DATE ACTION MENU (VIEW OR INQUIRE)
function openDateMenu(iso) {
  selectedMenuDate = iso;
  const niceDate = new Date(iso + "T12:00:00").toLocaleDateString("en-ZA", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
  $("dateMenuTitle").textContent = niceDate;
  $("dateMenuEvents").classList.add("hidden");
  $("dateMenuEvents").innerHTML = "";
  $("btnDateAddGig").classList.toggle("hidden", !isBand);
  $("dateMenuModal").classList.remove("hidden");
}

$("btnDateView").addEventListener("click", () => {
  const source = isBand ? privateGigs.filter((g) => g.status !== "Cancelled") : publicEvents;
  const dayEvents = source.filter((ev) => ev.date === selectedMenuDate);
  const box = $("dateMenuEvents");
  box.classList.remove("hidden");

  if (dayEvents.length === 0) {
    box.innerHTML = `<div class="card muted" style="font-size:0.84rem">No shows booked on this date yet — it looks open!</div>`;
    return;
  }

  box.innerHTML = dayEvents.map((e) => `
    <div class="card" style="background:#0f172a;padding:10px">
      <div class="card-top">
        <strong>${e.act}</strong>
        <span class="tag">${e.status || "Booked"}</span>
      </div>
      <div class="card-meta">${e.venue ? e.venue + " • " : ""}${e.area || ""} ${e.startTime ? "• " + e.startTime : ""}</div>
    </div>
  `).join("");
});

$("btnDateInquire").addEventListener("click", () => {
  $("dateMenuModal").classList.add("hidden");
  openGuestInquiry(selectedMenuDate);
});

$("btnDateAddGig").addEventListener("click", () => {
  $("dateMenuModal").classList.add("hidden");
  openGigModal(null, selectedMenuDate);
});

// ALL UPCOMING SHOWS MODAL
$("btnViewAllUpcoming").addEventListener("click", () => {
  const today = todayISO();
  const list = isBand
    ? privateGigs.filter((g) => g.date >= today && g.status !== "Cancelled")
    : publicEvents.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date));

  const el = $("upcomingModalList");
  if (list.length === 0) {
    el.innerHTML = `<div class="card muted">No upcoming shows listed yet.</div>`;
  } else if (isBand) {
    el.innerHTML = list.map((g) => renderGigCardHTML(g)).join("");
    bindGigCardEvents(el);
  } else {
    el.innerHTML = list.map((e) => `
      <div class="card">
        <div class="card-top">
          <strong>${e.date} — ${e.act}</strong>
          <span class="tag">${e.status || "Booked"}</span>
        </div>
        <div class="card-meta">${e.venue ? e.venue + " • " : ""}${e.area || ""} ${e.startTime ? "• " + e.startTime : ""}</div>
      </div>
    `).join("");
  }

  $("upcomingModal").classList.remove("hidden");
});

// PIPELINE & CRM RENDERING
$("statusFilter").addEventListener("change", renderPipeline);
$("searchGigs").addEventListener("input", renderPipeline);

function renderPipeline() {
  const filter = $("statusFilter").value;
  const term = $("searchGigs").value.toLowerCase().trim();
  const today = todayISO();

  const filtered = privateGigs.filter((g) => {
    if (filter === "ACTIVE" && ["Completed", "Cancelled"].includes(g.status)) return false;
    else if (filter === "FOLLOWUP" && !(g.followUpDate && g.followUpDate <= today && !["Booked", "Completed", "Cancelled"].includes(g.status))) return false;
    else if (!["ACTIVE", "FOLLOWUP"].includes(filter) && g.status !== filter) return false;

    if (term) {
      const hay = `${g.venue} ${g.area} ${g.client} ${g.act} ${g.notes}`.toLowerCase();
      if (!hay.includes(term)) return false;
    }
    return true;
  });

  const el = $("pipelineList");
  if (filtered.length === 0) {
    el.innerHTML = `<div class="card muted">No leads or gigs match this filter.</div>`;
    return;
  }
  el.innerHTML = filtered.map((g) => renderGigCardHTML(g)).join("");
  bindGigCardEvents(el);
}
buildGoogleCalendarUrl(g)
function buildGoogleCalendarUrl(g) {
  const statusTag = g.status && g.status !== "Booked" ? `[${g.status.toUpperCase()}] ` : "";
  const title = `${statusTag}${g.act}: ${g.venue || "TBD"}`;
  const details = [
    `Act: ${g.act}`,
    `Status: ${g.status || "Pending"}`,
    g.client ? `Client: ${g.client}` : "",
    g.phone ? `Phone: ${g.phone}` : "",
    g.fee ? `Fee: ${fmtZAR(g.fee)}` : "",
    g.notes || ""
  ].filter(Boolean).join("\n");

  const location = [g.venue, g.area].filter(Boolean).join(", ");
  const dateCompact = (g.date || todayISO()).replace(/-/g, "");

  let datesParam = `${dateCompact}/${dateCompact}`;
  if (g.startTime && /^\d{2}:\d{2}/.test(g.startTime)) {
    const [hh, mm] = g.startTime.split(":").map(Number);
    const startStr = `${dateCompact}T${String(hh).padStart(2, "0")}${String(mm).padStart(2, "0")}00`;
    const endHour = (hh + 3) % 24;
    const endStr = `${dateCompact}T${String(endHour).padStart(2, "0")}${String(mm).padStart(2, "0")}00`;
    datesParam = `${startStr}/${endStr}`;
  }

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: datesParam,
    details,
    location
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
function renderGigCardHTML(g) {
  const today = todayISO();
  const isDue = g.followUpDate && g.followUpDate <= today && !["Booked", "Completed", "Cancelled"].includes(g.status);
  const net = calcNetProfit(g);
  const phoneClean = (g.phone || "").replace(/\D/g, "");
  const waNum = phoneClean.startsWith("0") ? "27" + phoneClean.slice(1) : phoneClean;

  return `
    <div class="card">
      <div class="card-top">
        <div>
          <strong>${g.date || "TBD"} • ${g.venue || "Unnamed"} (${g.area || "No Area"})</strong>
          <div class="card-meta">
            <span class="tag">${g.act}</span>
            <span class="tag">${g.status}</span>
            ${isDue ? `<span class="tag tag-due">Follow-Up Due: ${g.followUpDate}</span>` : ""}
            ${g.client ? ` • Client: ${g.client}` : ""}
          </div>
        </div>
        <div style="text-align:right">
          <strong>${fmtZAR(g.fee)}</strong>
          <div class="card-meta">Net: ${fmtZAR(net)}</div>
        </div>
      </div>
      ${g.notes ? `<div class="card-meta">${g.notes.slice(0, 140)}${g.notes.length > 140 ? "..." : ""}</div>` : ""}
      <div class="card-actions">
      <a class="btn btn-outline btn-sm" href="${buildGoogleCalendarUrl(g)}" target="_blank" rel="noopener">Add to Cal</a>
        <button class="btn btn-gold btn-sm" data-edit-gig="${g.id}">Open / Edit</button>
        ${waNum ? `<a class="btn btn-ghost btn-sm" href="https://wa.me/${waNum}" target="_blank">WhatsApp</a>` : ""}
        ${g.phone ? `<a class="btn btn-ghost btn-sm" href="tel:${g.phone}">Call</a>` : ""}
        ${g.status === "Booked" ? `<button class="btn btn-outline btn-sm" data-inv-gig="${g.id}">Invoice</button>` : ""}
        ${g.status === "Booked" ? `<button class="btn btn-outline btn-sm" data-pos-gig="${g.id}">Poster</button>` : ""}
      </div>
    </div>
  `;
}

function bindGigCardEvents(container) {
  container.querySelectorAll("[data-edit-gig]").forEach((b) => {
    b.addEventListener("click", () => {
      const gig = privateGigs.find((x) => x.id === b.dataset.editGig);
      if (gig) openGigModal(gig);
    });
  });
  container.querySelectorAll("[data-inv-gig]").forEach((b) => {
    b.addEventListener("click", () => {
      const gig = privateGigs.find((x) => x.id === b.dataset.invGig);
      if (gig) openInvoiceModal(gig);
    });
  });
  container.querySelectorAll("[data-pos-gig]").forEach((b) => {
    b.addEventListener("click", () => {
      const gig = privateGigs.find((x) => x.id === b.dataset.posGig);
      if (gig) openPosterModal(gig);
    });
  });
}

// GIG EDITOR & EQUAL ACCESS
$("btnNewGigCal").addEventListener("click", () => openGigModal(null, todayISO()));
$("btnNewGigPipe").addEventListener("click", () => openGigModal(null, todayISO()));

function canEditGig() {
  return isBand;
}

function openGigModal(gig = null, presetDate = "") {
  $("gigForm").reset();
  $("gigId").value = gig ? gig.id : "";
  $("gigModalTitle").textContent = gig ? `${gig.venue || "Gig"} (${gig.act})` : "New Lead / Gig / Block";

  const editable = canEditGig();
  $("gigFieldset").disabled = !editable;
  $("readOnlyNotice").classList.toggle("hidden", editable);
  $("btnSaveGig").classList.toggle("hidden", !editable);
  $("btnDeleteGig").classList.toggle("hidden", !gig || !editable);

  if (gig && gig.lastEditedBy) {
    $("auditTrailBanner").textContent = `Last updated by ${gig.lastEditedBy} on ${gig.lastEditedAt || ""}`;
    $("auditTrailBanner").classList.remove("hidden");
  } else {
    $("auditTrailBanner").classList.add("hidden");
  }

  if (gig) {
    $("gigAct").value = gig.act || "The Shades";
    $("gigStatus").value = gig.status || "Lead";
    $("gigDate").value = gig.date || "";
    $("gigVenue").value = gig.venue || "";
    $("gigArea").value = gig.area || "";
    $("gigPublicPrivacy").value = gig.publicPrivacy || "show_venue";
    $("gigClient").value = gig.client || "";
    $("gigPhone").value = gig.phone || "";
    $("gigFollowUp").value = gig.followUpDate || "";
    $("gigLoadIn").value = gig.loadIn || "";
    $("gigStartTime").value = gig.startTime || "";
    $("gigDuration").value = gig.duration || "";
    $("finFee").value = gig.fee || 0;
    $("finDeposit").value = gig.deposit || 0;
    $("finDepositPaid").value = gig.depositPaid || "No";
    $("finPayMethod").value = gig.payMethod || "EFT";
    $("finKm").value = gig.km || 0;
    $("finFuel").value = gig.fuel || 0;
    $("finSoundType").value = gig.soundType || "Own JBL Rig";
    $("finSoundCost").value = gig.soundCost || 0;
    $("finTolls").value = gig.tolls || 0;
    $("finOtherCost").value = gig.otherCost || 0;
    $("finSplitPct").value = gig.splitPct ?? 50;
    $("gigNotes").value = gig.notes || "";
      
    const isBooked = gig.status === "Booked";
    $("btnOpenInvoice").classList.toggle("hidden", !isBooked);
    $("btnOpenPoster").classList.toggle("hidden", !isBooked);      
    $("btnOpenInvoice").onclick = () => openInvoiceModal(gig);
    $("btnOpenPoster").onclick = () => openPosterModal(gig);

    $("commentsSection").classList.remove("hidden");
    listenComments(gig.id);
  } else {
    $("gigAct").value = "The Shades";
    $("gigDate").value = presetDate;
    $("btnOpenInvoice").classList.add("hidden");
    $("btnOpenPoster").classList.add("hidden");
    $("commentsSection").classList.add("hidden");
  }

  recalcLiveFinancials();
  $("gigModal").classList.remove("hidden");
}

// LIVE ZAR FINANCIAL & FUEL CALCULATIONS
["finFee", "finDeposit", "finDepositPaid", "finKm", "finFuel", "finSoundCost", "finTolls", "finOtherCost", "finSplitPct", "gigAct"].forEach((id) => {
  $(id).addEventListener("input", () => {
    if (id === "finKm") {
      const est = Math.round(Number($("finKm").value || 0) * Number(myProfile.fuelRate || appSettings.fuelRate || 3.2));
      $("fuelHint").textContent = `(Est: R${est})`;
      if (Number($("finFuel").value) === 0) $("finFuel").value = est;
    }
    recalcLiveFinancials();
  });
});

function calcNetProfit(g) {
  const fee = Number(g.fee || 0);
  const costs = Number(g.fuel || 0) + Number(g.soundCost || 0) + Number(g.tolls || 0) + Number(g.otherCost || 0);
  return fee - costs;
}

function recalcLiveFinancials() {
  const fee = Number($("finFee").value || 0);
  const dep = Number($("finDeposit").value || 0);
  const depPaid = $("finDepositPaid").value === "Yes";
  const net = fee - (Number($("finFuel").value || 0) + Number($("finSoundCost").value || 0) + Number($("finTolls").value || 0) + Number($("finOtherCost").value || 0));
  const bal = depPaid ? Math.max(0, fee - dep) : fee;

  $("calcNetProfit").textContent = `Net Profit: ${fmtZAR(net)}`;
  $("calcBalanceDue").textContent = `Balance Due: ${fmtZAR(bal)}`;

  if ($("gigAct").value === "The Shades") {
    const pct = Number($("finSplitPct").value || 50) / 100;
    $("calcDuoSplit").textContent = `Doulton: ${fmtZAR(net * pct)} | Danny: ${fmtZAR(net * (1 - pct))}`;
  } else {
    $("calcDuoSplit").textContent = "";
  }
}

// SAVE GIG + SYNC TO PUBLIC SCHEDULE
$("gigForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = $("gigId").value || doc(collection(db, "gigs")).id;
  const existing = privateGigs.find((x) => x.id === id);

  const dateVal = $("gigDate").value;
  const actVal = $("gigAct").value;
  const statusVal = $("gigStatus").value;
  if (statusVal === "Booked" && dateVal) {
    const conflict = privateGigs.find((g) => g.id !== id && g.date === dateVal && g.status === "Booked");
    if (conflict && !confirm(`Conflict Alert: "${conflict.act}" already has a booked entry on ${dateVal} (${conflict.venue}). Save anyway?`)) {
      return;
    }
  }

  const payload = {
    act: actVal,
    status: statusVal,
    date: dateVal,
    venue: $("gigVenue").value.trim(),
    area: $("gigArea").value.trim(),
    publicPrivacy: $("gigPublicPrivacy").value,
    client: $("gigClient").value.trim(),
    phone: $("gigPhone").value.trim(),
    followUpDate: $("gigFollowUp").value,
    loadIn: $("gigLoadIn").value.trim(),
    startTime: $("gigStartTime").value,
    duration: $("gigDuration").value.trim(),
    fee: Number($("finFee").value || 0),
    deposit: Number($("finDeposit").value || 0),
    depositPaid: $("finDepositPaid").value,
    payMethod: $("finPayMethod").value,
    km: Number($("finKm").value || 0),
    fuel: Number($("finFuel").value || 0),
    soundType: $("finSoundType").value,
    soundCost: Number($("finSoundCost").value || 0),
    tolls: Number($("finTolls").value || 0),
    otherCost: Number($("finOtherCost").value || 0),
    splitPct: Number($("finSplitPct").value || 50),
    notes: $("gigNotes").value.trim(),
    ownerEmail: existing?.ownerEmail || currentUser.email,
    lastEditedBy: myProfile.stageName || bandIdentity.name,
    lastEditedAt: new Date().toLocaleString("en-ZA")
  };

  await setDoc(doc(db, "gigs", id), payload, { merge: true });

  const pubRef = doc(db, "public_schedule", id);
  if (statusVal === "Booked" || actVal === "Unavailable") {
    const priv = payload.publicPrivacy;
    await setDoc(pubRef, {
      date: dateVal,
      act: actVal,
      status: actVal === "Unavailable" ? "Unavailable" : "Booked",
      venue: priv === "show_venue" ? payload.venue : "",
      area: priv === "busy_only" ? "" : payload.area,
      startTime: priv === "busy_only" ? "" : payload.startTime
    });
  } else {
    await deleteDoc(pubRef).catch(() => {});
  }

  $("gigModal").classList.add("hidden");
  if (statusVal === "Booked" && existing?.status !== "Booked") {
    if (confirm("Gig confirmed as Booked! Open the Booking Confirmation & ZAR Invoice now?")) {
      openInvoiceModal({ id, ...payload });
    }
  }
});

$("btnDeleteGig").addEventListener("click", async () => {
  const id = $("gigId").value;
  if (!id || !confirm("Delete this gig permanently?")) return;
  await deleteDoc(doc(db, "gigs", id));
  await deleteDoc(doc(db, "public_schedule", id)).catch(() => {});
  $("gigModal").classList.add("hidden");
});

// CROSS-BROTHER COMMENTS
function listenComments(gigId) {
  if (unsubComments) unsubComments();
  unsubComments = onSnapshot(query(collection(db, "gigs", gigId, "comments"), orderBy("createdAt", "asc")), (snap) => {
    const list = $("commentsList");
    list.innerHTML = snap.docs.map((d) => {
      const c = d.data();
      return `<div class="comment-item"><small>${c.authorName} • ${c.timeStr || ""}</small>${c.text}</div>`;
    }).join("") || `<div class="muted" style="font-size:0.8rem">No comments yet.</div>`;
  });
}

$("btnPostComment").addEventListener("click", async () => {
  const gigId = $("gigId").value;
  const text = $("newCommentText").value.trim();
  if (!gigId || !text) return;
  await addDoc(collection(db, "gigs", gigId, "comments"), {
    text,
    authorName: myProfile.stageName || bandIdentity.name,
    authorEmail: currentUser.email,
    timeStr: new Date().toLocaleString("en-ZA"),
    createdAt: serverTimestamp()
  });
  $("newCommentText").value = "";
});

// GUEST DYNAMIC INQUIRY FORM
$("btnOpenInquiry").addEventListener("click", () => openGuestInquiry(todayISO()));

function openGuestInquiry(dateStr) {
  $("guestInquiryForm").reset();
  $("inqDate").value = dateStr || todayISO();
  $("dynamicOccasionFields").classList.add("hidden");
  $("dynamicOccasionFields").innerHTML = "";
  $("inquiryModal").classList.remove("hidden");
}

$("inqOccasion").addEventListener("change", () => {
  const occ = $("inqOccasion").value;
  const box = $("dynamicOccasionFields");
  if (!occ) {
    box.classList.add("hidden");
    box.innerHTML = "";
    return;
  }
  box.classList.remove("hidden");

  if (occ === "Bar / Restaurant") {
    box.innerHTML = `
      <label>Is this a once-off evening or potential regular slot?</label>
      <select id="dynField1"><option>Once-off Night</option><option>Potential Monthly / Regular Slot</option></select>
      <label>Estimated Venue Capacity & Vibe</label>
      <input type="text" id="dynField2" placeholder="e.g. 80 seats, family restaurant / lively pub" />
    `;
  } else if (occ === "Birthday") {
    box.innerHTML = `
      <label>Name & Age of the Birthday Person *</label>
      <input type="text" id="dynField1" placeholder="e.g. Sarah turning 40" required />
      <label>Estimated Guest Count & Indoor/Outdoor Setup</label>
      <input type="text" id="dynField2" placeholder="e.g. 50 guests, covered patio" />
    `;
  } else if (occ === "Wedding") {
    box.innerHTML = `
      <label>Which Parts of the Wedding Need Music? *</label>
      <select id="dynField1"><option>Reception Party Only</option><option>Canapés / Pre-Drinks + Reception</option><option>Full Package (Ceremony, Canapés & Reception)</option></select>
      <label>Couple's Names & Estimated Guest Count</label>
      <input type="text" id="dynField2" placeholder="e.g. Johan & Megan — ~110 guests (need mic for speeches?)" />
    `;
  } else if (occ === "Corporate") {
    box.innerHTML = `
      <label>Company / Organization Name *</label>
      <input type="text" id="dynField1" placeholder="Company name" required />
      <label>Music Style Needed</label>
      <select id="dynField2"><option>Background Acoustic / Dinner Vibe</option><option>Upbeat Year-End / Awards Party</option></select>
    `;
  } else if (occ === "Festival / Market Day") {
    box.innerHTML = `
      <label>Event / Festival Name *</label>
      <input type="text" id="dynField1" placeholder="Event name" required />
      <label>Expected Crowd Size & Stage Setup</label>
      <input type="text" id="dynField2" placeholder="e.g. 300+ visitors, outdoor marquee" />
    `;
  } else {
    box.innerHTML = `
      <label>Brief Description of Function *</label>
      <input type="text" id="dynField1" placeholder="e.g. Anniversary, engagement, fundraiser" required />
      <label>Estimated Guest Count</label>
      <input type="text" id="dynField2" placeholder="e.g. 40 guests" />
    `;
  }
});

$("guestInquiryForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const d1 = $("dynField1")?.value || "";
  const d2 = $("dynField2")?.value || "";

  await addDoc(collection(db, "inquiries"), {
    date: $("inqDate").value,
    act: $("inqAct").value,
    clientName: $("inqName").value.trim(),
    phone: $("inqPhone").value.trim(),
    area: $("inqArea").value.trim(),
    venue: $("inqVenue").value.trim(),
    startTime: $("inqTime").value,
    duration: $("inqDuration").value,
    occasion: $("inqOccasion").value,
    soundNeeded: $("inqSound").value,
    occasionDetails: [d1, d2].filter(Boolean).join(" | "),
    extra: $("inqExtra").value.trim(),
    status: "New",
    createdAt: serverTimestamp()
  });

  $("inquiryModal").classList.add("hidden");
  alert("Thank you! Your booking inquiry has been sent to The Shades. We will contact you on WhatsApp/phone shortly.");
});

// RENDER & CONVERT INQUIRIES (BAND ONLY)
function renderInquiries() {
  const el = $("inquiriesList");
  if (inquiries.length === 0) {
    el.innerHTML = `<div class="card muted">No guest booking inquiries yet.</div>`;
    return;
  }
  el.innerHTML = inquiries.map((inq) => `
    <div class="card">
      <div class="card-top">
        <strong>${inq.date} • ${inq.act} — ${inq.occasion}</strong>
        <span class="tag ${inq.status === "New" ? "tag-due" : ""}">${inq.status}</span>
      </div>
      <div class="card-meta">
        Client: <strong>${inq.clientName}</strong> (${inq.phone}) • ${inq.venue}, ${inq.area}<br/>
        Time: ${inq.startTime} (${inq.duration}) • Sound: ${inq.soundNeeded}<br/>
        Details: ${inq.occasionDetails} ${inq.extra ? "• Notes: " + inq.extra : ""}
      </div>
      <div class="card-actions">
        <button class="btn btn-gold btn-sm" data-conv-inq="${inq.id}">Convert to CRM Lead</button>
        <button class="btn btn-danger btn-sm" data-del-inq="${inq.id}">Dismiss</button>
      </div>
    </div>
  `).join("");

  el.querySelectorAll("[data-conv-inq]").forEach((b) => {
    b.addEventListener("click", async () => {
      const inq = inquiries.find((x) => x.id === b.dataset.convInq);
      if (!inq) return;
      await setDoc(doc(db, "inquiries", inq.id), { status: "Handled" }, { merge: true });
      openGigModal(null, inq.date);
      $("gigAct").value = inq.act === "Unsure" ? "The Shades" : inq.act;
      $("gigVenue").value = inq.venue;
      $("gigArea").value = inq.area;
      $("gigClient").value = inq.clientName;
      $("gigPhone").value = inq.phone;
      $("gigStartTime").value = inq.startTime;
      $("gigDuration").value = inq.duration;
      $("gigNotes").value = `Web Inquiry (${inq.occasion}): ${inq.occasionDetails}. Sound: ${inq.soundNeeded}. ${inq.extra}`;
    });
  });

  el.querySelectorAll("[data-del-inq]").forEach((b) => {
    b.addEventListener("click", async () => {
      if (confirm("Delete this inquiry?")) await deleteDoc(doc(db, "inquiries", b.dataset.delInq));
    });
  });
}

// VENUES DIRECTORY
$("btnNewVenue").addEventListener("click", () => { $("venueForm").reset(); $("venueModal").classList.remove("hidden"); });

$("venueForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  await addDoc(collection(db, "venues"), {
    name: $("venName").value.trim(),
    area: $("venArea").value.trim(),
    contact: $("venContact").value.trim(),
    phone: $("venPhone").value.trim(),
    typicalRate: Number($("venRate").value || 0),
    notes: $("venNotes").value.trim()
  });
  $("venueModal").classList.add("hidden");
});

function renderVenues() {
  $("savedVenuesDatalist").innerHTML = venues.map((v) => `<option value="${v.name}">${v.area}</option>`).join("");
  const el = $("venuesList");
  if (venues.length === 0) {
    el.innerHTML = `<div class="card muted">No saved venues yet. Add recurring pubs, restaurants, or wedding venues here.</div>`;
    return;
  }
  el.innerHTML = venues.map((v) => `
    <div class="card">
      <div class="card-top">
        <strong>${v.name} — ${v.area}</strong>
        <span>Typical: ${fmtZAR(v.typicalRate)}</span>
      </div>
      <div class="card-meta">${v.contact ? v.contact + " • " : ""}${v.phone || ""} ${v.notes ? "<br/>" + v.notes : ""}</div>
    </div>
  `).join("");
}

// AUTO-FILL BOOKING CONFIRMATION, QUOTE & ZAR INVOICE
let currentInvoiceGig = null;

function openInvoiceModal(gig) {
  currentInvoiceGig = gig;
  $("invDocType").value = gig.status === "Quoted" ? "QUOTE" : gig.status === "Completed" ? "TAX / FINAL INVOICE" : "BOOKING CONFIRMATION & INVOICE";
  $("invAddress").value = $("invAddress").value || "43 Uitzicht Dr, Modjadjiskloof";
  renderInvoicePreview();
  $("invoiceModal").classList.remove("hidden");
}

["invDocType", "invPerkNote", "invAddress"].forEach((id) => {
  $(id).addEventListener("input", renderInvoicePreview);
});

function getInvoiceMeta(gig) {
  const invNum = `SHD-${(gig.date || "2026").replace(/-/g, "").slice(2, 8)}-${gig.id.slice(0, 3).toUpperCase()}`;
  const fee = Number(gig.fee || 0);
  const dep = Number(gig.deposit || 0);
  const depPaid = gig.depositPaid === "Yes";
  const isCompleted = gig.status === "Completed";
  const bal = isCompleted ? 0 : depPaid ? Math.max(0, fee - dep) : fee;
  const docType = $("invDocType").value || "BOOKING CONFIRMATION & INVOICE";
  const perkNote = $("invPerkNote").value.trim();
  const address = $("invAddress").value.trim();
  const bank = appSettings.bank || "Capitec Savings";
  const accHolder = appSettings.accHolder || "DG Robson";
  const accNum = appSettings.accNum || "16295 12549";
  const stamp = isCompleted ? "PAID IN FULL" : (dep > 0 && depPaid) ? "DEPOSIT PAID" : "";
  const setsText = gig.duration || "Standard Sets";
  return { invNum, fee, dep, depPaid, isCompleted, bal, docType, perkNote, address, bank, accHolder, accNum, stamp, setsText };
}

function renderInvoicePreview() {
  if (!currentInvoiceGig) return;
  const gig = currentInvoiceGig;
  const m = getInvoiceMeta(gig);
  const shadesLogo = logos.find((l) => l.category === "shades");

  $("invoicePrintable").innerHTML = `
    <div class="inv-head">
      <div>
        ${shadesLogo ? `<img src="${shadesLogo.dataUrl}" style="max-height:60px;margin-bottom:6px;display:block;" />` : ""}
        <h2>${m.docType}</h2>
        <p><strong>${appSettings.bizName}</strong></p>
        ${m.address ? `<p>${m.address}</p>` : ""}
        <p>${appSettings.phone ? appSettings.phone + " | " : ""}${appSettings.email}</p>
      </div>
      <div style="text-align:right">
        <p><strong>Ref #:</strong> ${m.invNum}</p>
        <p><strong>Issued:</strong> ${todayISO()}</p>
        <p><strong>Status:</strong> ${gig.status.toUpperCase()}</p>
        ${m.stamp ? `<span class="inv-stamp">${m.stamp}</span>` : ""}
      </div>
    </div>

    <div style="display:flex;justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;gap:10px;">
      <div>
        <strong>BILL TO / EVENT HOST:</strong><br/>
        ${gig.client || gig.venue}<br/>
        Venue: ${gig.venue} (${gig.area})<br/>
        Contact: ${gig.phone || "-"}
      </div>
      <div style="text-align:right">
        <strong>PERFORMANCE DETAILS:</strong><br/>
        Date: ${gig.date}<br/>
        Time: ${gig.startTime || "TBD"}
      </div>
    </div>

    <table class="inv-table">
      <thead>
        <tr><th>Description</th><th>Details</th><th>Amount (ZAR)</th></tr>
      </thead>
      <tbody>
        <tr>
          <td>Live Musical Performance — <strong>${gig.act}</strong></td>
          <td>${m.setsText}</td>
          <td>${fmtZAR(m.fee)}</td>
        </tr>
        ${m.perkNote ? `<tr><td>Additional / Perks / Rider</td><td>${m.perkNote}</td><td>Included</td></tr>` : ""}
      </tbody>
    </table>

    <div class="inv-totals">
      <p>Total Performance Fee: <strong>${fmtZAR(m.fee)}</strong></p>
      ${m.dep > 0 ? `<p>Booking Deposit (${m.depPaid ? "PAID" : "Required"}): <strong>${fmtZAR(m.dep)}</strong></p>` : ""}
      <p style="font-size:1.15rem;margin-top:4px;">Balance Due: <strong>${fmtZAR(m.bal)}</strong></p>
    </div>

    <div style="background:#f8fafc;border:1px solid #cbd5e1;padding:12px;border-radius:6px;font-size:0.85rem;">
      <strong>EFT BANKING DETAILS (ZAR):</strong><br/>
      Bank: ${m.bank} | Account Holder: ${m.accHolder}<br/>
      Account #: ${m.accNum} | Reference: <strong>${m.invNum}</strong>
      ${appSettings.terms ? `<br/><br/><strong>Terms:</strong> ${appSettings.terms}` : ""}
    </div>
  `;
}

async function buildStyledInvoiceCanvas() {
  const gig = currentInvoiceGig;
  const m = getInvoiceMeta(gig);
  const shadesObj = logos.find((l) => l.category === "shades");
  const shadesImg = await loadImg(shadesObj?.dataUrl);

  const c = document.createElement("canvas");
  c.width = 1000;
  c.height = 1260;
  const ctx = c.getContext("2d");

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, c.width, 210);
  if (shadesImg) {
    const sw = 120;
    const sh = (shadesImg.height / shadesImg.width) * sw;
    ctx.drawImage(shadesImg, 50, 45, sw, Math.min(sh, 110));
  }
  const textX = shadesImg ? 195 : 50;
  ctx.fillStyle = "#f59e0b";
  ctx.font = "900 32px sans-serif";
  ctx.fillText(m.docType, textX, 82);
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 24px sans-serif";
  ctx.fillText(appSettings.bizName, textX, 122);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "20px sans-serif";
  ctx.fillText([m.address, appSettings.phone, appSettings.email].filter(Boolean).join(" • "), textX, 158);

  ctx.textAlign = "right";
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText(`REF: ${m.invNum}`, 950, 75);
  ctx.fillStyle = "#cbd5e1";
  ctx.font = "18px sans-serif";
  ctx.fillText(`Issued: ${todayISO()}`, 950, 108);
  if (m.stamp) {
    ctx.fillStyle = "#22c55e";
    ctx.font = "900 22px sans-serif";
    ctx.fillText(m.stamp, 950, 155);
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("BILL TO / EVENT HOST", 50, 275);
  ctx.font = "21px sans-serif";
  ctx.fillText(gig.client || gig.venue, 50, 310);
  ctx.fillText(`${gig.venue} (${gig.area})`, 50, 342);
  ctx.fillText(`Contact: ${gig.phone || "-"}`, 50, 374);

  ctx.textAlign = "right";
  ctx.font = "bold 18px sans-serif";
  ctx.fillText("PERFORMANCE DETAILS", 950, 275);
  ctx.font = "21px sans-serif";
  ctx.fillText(`Date: ${gig.date}`, 950, 310);
  ctx.fillText(`Time: ${gig.startTime || "TBD"}`, 950, 342);

  ctx.textAlign = "left";
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(50, 430, 900, 52);
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.strokeRect(50, 430, 900, m.perkNote ? 185 : 125);
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("Description", 70, 463);
  ctx.fillText("Details", 450, 463);
  ctx.textAlign = "right";
  ctx.fillText("Amount (ZAR)", 930, 463);

  ctx.textAlign = "left";
  ctx.font = "21px sans-serif";
  ctx.fillText(`Live Performance — ${gig.act}`, 70, 522);
  ctx.fillText(m.setsText, 450, 522);
  ctx.textAlign = "right";
  ctx.font = "bold 22px sans-serif";
  ctx.fillText(fmtZAR(m.fee), 930, 522);

  if (m.perkNote) {
    ctx.textAlign = "left";
    ctx.font = "20px sans-serif";
    ctx.fillText("Additional / Perks", 70, 582);
    ctx.fillText(m.perkNote, 450, 582);
    ctx.textAlign = "right";
    ctx.fillText("Included", 930, 582);
  }

  const totY = m.perkNote ? 690 : 635;
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.font = "22px sans-serif";
  ctx.fillText(`Total Performance Fee:  ${fmtZAR(m.fee)}`, 950, totY);
  if (m.dep > 0) {
    ctx.fillText(`Deposit (${m.depPaid ? "PAID" : "Required"}):  ${fmtZAR(m.dep)}`, 950, totY + 38);
  }
  ctx.fillStyle = "#0f172a";
  ctx.font = "900 30px sans-serif";
  ctx.fillText(`BALANCE DUE:  ${fmtZAR(m.bal)}`, 950, m.dep > 0 ? totY + 90 : totY + 52);

  const eftY = m.dep > 0 ? totY + 145 : totY + 108;
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(50, eftY, 900, 210);
  ctx.strokeStyle = "#cbd5e1";
  ctx.strokeRect(50, eftY, 900, 210);
  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 20px sans-serif";
  ctx.fillText("EFT BANKING DETAILS (ZAR)", 76, eftY + 42);
  ctx.font = "21px sans-serif";
  ctx.fillText(`Bank: ${m.bank}  |  Account Holder: ${m.accHolder}`, 76, eftY + 80);
  ctx.fillText(`Account #: ${m.accNum}  |  Reference: ${m.invNum}`, 76, eftY + 114);
  if (appSettings.terms) {
    ctx.fillStyle = "#475569";
    ctx.font = "18px sans-serif";
    wrapText(ctx, `Terms: ${appSettings.terms}`, 76, eftY + 158, 845, 25);
  }

  return c;
}

$("btnPrintInvoice").addEventListener("click", () => window.print());

$("btnDownloadInvoicePng").addEventListener("click", async () => {
  if (!currentInvoiceGig) return;
  const c = await buildStyledInvoiceCanvas();
  const link = document.createElement("a");
  link.download = `The-Shades-${currentInvoiceGig.date || todayISO()}.png`;
  link.href = c.toDataURL("image/png");
  link.click();
});

$("btnShareInvoice").addEventListener("click", async () => {
  if (!currentInvoiceGig) return;
  const c = await buildStyledInvoiceCanvas();
  c.toBlob(async (blob) => {
    const file = new File([blob], `The-Shades-Invoice-${currentInvoiceGig.date}.png`, { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: "Booking Confirmation & Invoice" });
    } else {
      alert("Direct sharing isn't supported on this browser — use Download Styled PNG instead.");
    }
  });
});

$("btnCopyInvoiceWa").addEventListener("click", () => {
  if (!currentInvoiceGig) return;
  const gig = currentInvoiceGig;
  const m = getInvoiceMeta(gig);
  const msg = [
    `*${m.docType}*`,
    `Ref: ${m.invNum}`,
    `Date: ${gig.date} ${gig.startTime ? "@ " + gig.startTime : ""}`,
    `Details: ${m.setsText}`,
    `Venue: ${gig.venue} (${gig.area})`,
    `Total Fee: ${fmtZAR(m.fee)}`,
    m.dep > 0 ? `Deposit (${m.depPaid ? "PAID" : "Required"}): ${fmtZAR(m.dep)}` : "",
    `*Balance Due: ${fmtZAR(m.bal)}*`,
    m.perkNote ? `Notes: ${m.perkNote}` : "",
    ``,
    `EFT Details: ${m.bank} | ${m.accHolder} | Acc: ${m.accNum}`,
    `Ref: ${m.invNum}`
  ].filter(Boolean).join("\n");
  navigator.clipboard.writeText(msg).then(() => alert("WhatsApp invoice summary copied!"));
});

// BRAND LOGO MANAGER & SETTINGS
$("logoUploadForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const file = $("logoFile").files[0];
  if (!file) return;
  const compressedDataUrl = await compressImage(file, 360);
  await addDoc(collection(db, "logos"), {
    name: $("logoName").value.trim(),
    category: $("logoCategory").value,
    dataUrl: compressedDataUrl
  });
  $("logoUploadForm").reset();
});

function compressImage(file, maxW) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement("canvas");
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/png"));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function renderLogoGallery() {
  const el = $("logoGallery");
  el.innerHTML = logos.map((l) => `
    <div class="logo-item">
      <img src="${l.dataUrl}" alt="${l.name}" />
      <strong>${l.name}</strong><br/>
      <span class="muted">${l.category}</span><br/>
      <button class="btn btn-danger btn-sm" style="margin-top:4px;padding:2px 6px" data-del-logo="${l.id}">Remove</button>
    </div>
  `).join("");

  el.querySelectorAll("[data-del-logo]").forEach((b) => {
    b.addEventListener("click", async () => {
      if (confirm("Remove this logo?")) await deleteDoc(doc(db, "logos", b.dataset.delLogo));
    });
  });
}

function populateSettingsForm() {
  $("setBizName").value = appSettings.bizName || "";
  $("setPhone").value = appSettings.phone || "";
  $("setEmail").value = appSettings.email || "";
  $("setBank").value = appSettings.bank || "";
  $("setAccHolder").value = appSettings.accHolder || "";
  $("setAccNum").value = appSettings.accNum || "";
  $("setFuelRate").value = appSettings.fuelRate || 3.2;
  $("setTerms").value = appSettings.terms || "";
}

$("settingsForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  await setDoc(doc(db, "settings", "general"), {
    bizName: $("setBizName").value.trim(),
    phone: $("setPhone").value.trim(),
    email: $("setEmail").value.trim(),
    bank: $("setBank").value.trim(),
    accHolder: $("setAccHolder").value.trim(),
    accNum: $("setAccNum").value.trim(),
    fuelRate: Number($("setFuelRate").value || 3.2),
    terms: $("setTerms").value.trim()
  }, { merge: true });
  alert("Invoice & business settings saved!");
});

// 60-SECOND POSTER STUDIO (ONE UNIFIED X/Y/SIZE/OPACITY SET FOR EVERY TEXT & IMAGE)
let posterBgImg = null;
let posterExtraImg = null;
let currentPosterGig = null;

const LAYER_KEYS = [
  "bg", "extra", "shades", "solo", "venue",
  "presents", "headline", "liveTag", "entry", "venueText", "dateText", "tagline"
];

const layerState = {};
function resetAllLayers() {
  LAYER_KEYS.forEach((k) => { layerState[k] = { x: 0, y: 0, scale: 1, opacity: 1 }; });
}
resetAllLayers();

function syncLayerSliders() {
  const key = $("posterLayerSelect").value;
  const st = layerState[key];
  $("layerX").value = st.x;
  $("layerY").value = st.y;
  $("layerScale").value = st.scale;
  $("layerOpacity").value = st.opacity;
}

$("posterLayerSelect").addEventListener("change", syncLayerSliders);

["layerX", "layerY", "layerScale", "layerOpacity"].forEach((id) => {
  $(id).addEventListener("input", () => {
    const key = $("posterLayerSelect").value;
    layerState[key] = {
      x: Number($("layerX").value),
      y: Number($("layerY").value),
      scale: Number($("layerScale").value),
      opacity: Number($("layerOpacity").value)
    };
    renderPosterCanvas();
  });
});

$("btnResetLayer").addEventListener("click", () => {
  const key = $("posterLayerSelect").value;
  layerState[key] = { x: 0, y: 0, scale: 1, opacity: 1 };
  syncLayerSliders();
  renderPosterCanvas();
});

function openPosterModal(gig) {
  currentPosterGig = gig;
  const isSolo = gig.act === "Doulton Gill" || gig.act === "Danny Shade";

  if (gig.act === "Doulton Gill") {
    $("posterAccent").value = "#38bdf8";
    $("posterSubColor").value = "#38bdf8";
  } else if (gig.act === "Danny Shade") {
    $("posterAccent").value = "#c084fc";
    $("posterSubColor").value = "#c084fc";
  } else {
    $("posterAccent").value = "#f59e0b";
    $("posterSubColor").value = "#f59e0b";
  }

  const shadesLogos = logos.filter((l) => l.category === "shades");
  $("posterShadesLogo").innerHTML = `<option value="">-- Hide / Text Only --</option>` +
    shadesLogos.map((l) => `<option value="${l.id}">${l.name}</option>`).join("");
  if (shadesLogos[0]) $("posterShadesLogo").value = shadesLogos[0].id;

  $("posterSoloLogoLabel").classList.toggle("hidden", !isSolo);
  $("posterSoloLogo").classList.toggle("hidden", !isSolo);
  if (isSolo) {
    const soloCat = gig.act === "Doulton Gill" ? "doulton" : "danny";
    const soloLogos = logos.filter((l) => l.category === soloCat);
    $("posterSoloLogo").innerHTML = `<option value="">-- Text Headline (${gig.act}) --</option>` +
      soloLogos.map((l) => `<option value="${l.id}">${l.name}</option>`).join("");
    if (soloLogos[0]) $("posterSoloLogo").value = soloLogos[0].id;
  }

  const venueLogos = logos.filter((l) => l.category === "venue");
  $("posterVenueLogo").innerHTML = `<option value="">-- No Venue Logo --</option>` +
    venueLogos.map((l) => `<option value="${l.id}">${l.name}</option>`).join("");

  $("posterHeadline").value = gig.act.toUpperCase();
  $("posterVenueText").value = `${gig.venue} • ${gig.area}`;
  const niceDate = gig.date ? new Date(gig.date + "T12:00:00").toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : "";
  $("posterDateText").value = `${niceDate}${gig.startTime ? " • " + gig.startTime : ""}`;
  $("posterTagline").value = `LIVE MUSIC • BOOKINGS: ${appSettings.phone || ""}`;
  $("posterEntryBadge").value = "";
  $("showPresents").checked = isSolo;
  $("showLiveTag").checked = !isSolo;

  resetAllLayers();
  $("posterLayerSelect").value = "bg";
  syncLayerSliders();

  posterBgImg = null;
  posterExtraImg = null;
  renderPosterCanvas();
  $("posterModal").classList.remove("hidden");
}

$("posterBgUpload").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      posterBgImg = img;
      $("posterLayerSelect").value = "bg";
      syncLayerSliders();
      renderPosterCanvas();
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
});

$("posterExtraUpload").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      posterExtraImg = img;
      $("posterLayerSelect").value = "extra";
      syncLayerSliders();
      renderPosterCanvas();
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
});

[
  "posterFormat", "posterTemplate", "posterAccent", "posterFrame", "posterEntryBadge",
  "posterShadesLogo", "posterSoloLogo", "posterVenueLogo",
  "posterOverlay", "posterBgBlur",
  "showPresents", "showLiveTag", "posterTextOutline", "posterFont",
  "posterHeadlineColor", "posterSubColor",
  "posterHeadline", "posterVenueText", "posterDateText", "posterTagline"
].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener("input", renderPosterCanvas);
  el.addEventListener("change", renderPosterCanvas);
});

function loadImg(src) {   
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = (text || "").split(" ");
  let line = "";
  let curY = y;
  for (let n = 0; n < words.length; n++) {
    const testLine = line + words[n] + " ";
    if (ctx.measureText(testLine).width > maxWidth && n > 0) {
      ctx.fillText(line.trim(), x, curY);
      line = words[n] + " ";
      curY += lineHeight;
    } else {
      line = testLine;
    }
  }
  ctx.fillText(line.trim(), x, curY);
  return curY;
}
function drawLayerImg(ctx, img, baseCenterX, baseCenterY, baseW, stateKey) {
  if (!img) return;
  const st = layerState[stateKey];
  const w = baseW * st.scale;
  const h = (img.height / img.width) * w;
  ctx.save();
  ctx.globalAlpha = st.opacity;
  ctx.drawImage(img, baseCenterX - w / 2 + st.x, baseCenterY - h / 2 + st.y, w, h);
  ctx.restore();
}
const lastBoxes = {};
function drawLayerText(ctx, text, x, y, baseSize, fontFamily, weight, color, maxW, useOutline, stateKey) {
  if (!text || !text.trim()) return y;
  const st = layerState[stateKey];
  const fontSize = Math.max(10, Math.round(baseSize * st.scale));
  const lineH = Math.round(fontSize * 1.12);
  ctx.save();
  ctx.globalAlpha = st.opacity;
  ctx.fillStyle = color;
  ctx.font = `${weight} ${fontSize}px ${fontFamily}`;
  const tx = x + st.x;
  const ty = y + st.y;
  if (useOutline) {
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = Math.max(4, Math.round(fontSize * 0.1));
    ctx.lineJoin = "round";
    ctx.strokeText(text, tx, ty);
  }
  const endY = wrapText(ctx, text, tx, ty, maxW, lineH);
  const tw = Math.min(maxW, Math.max(80, ctx.measureText(text).width));
  lastBoxes[stateKey] = {
    x1: tx - tw / 2 - 20,
    y1: ty - fontSize - 8,
    x2: tx + tw / 2 + 20,
    y2: endY + 18
  };
  ctx.restore();
  return endY;
} 
 
async function renderPosterCanvas() {
  const canvas = $("posterCanvas");
  const fmt = $("posterFormat").value;
  const tpl = $("posterTemplate").value;
  const accent = $("posterAccent").value || "#f59e0b";
  const frame = $("posterFrame").value;
  const font = $("posterFont").value || "sans-serif";
  const headlineColor = $("posterHeadlineColor").value || "#ffffff";
  const subColor = $("posterSubColor").value || accent;
  const useOutline = $("posterTextOutline").checked;
  const entryBadge = $("posterEntryBadge").value.trim().toUpperCase();
  const bgBlur = Number($("posterBgBlur")?.value || 0);

  canvas.width = 1080;
  canvas.height = fmt === "square" ? 1080 : fmt === "story" ? 1920 : 1350;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Background image controlled by layerState.bg
 const bgImg = posterBgImg;
if (bgImg) {
  const bgSt = layerState.bg;
  const scale = Math.max(canvas.width / bgImg.width, canvas.height / bgImg.height) * bgSt.scale;
  const w = bgImg.width * scale;
  const h = bgImg.height * scale;
  ctx.save();
  ctx.globalAlpha = bgSt.opacity;
  if (bgBlur > 0) ctx.filter = `blur(${bgBlur}px)`;
  ctx.drawImage(bgImg, (canvas.width - w) / 2 + bgSt.x, (canvas.height - h) / 2 + bgSt.y, w, h);
  ctx.restore();
}


// Dark overlay
  const ov = Number($("posterOverlay")?.value || 0.45);
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, "rgba(9,13,22," + Math.min(0.95, ov + 0.15) + ")");
  grad.addColorStop(0.5, "rgba(9,13,22," + (ov * 0.65) + ")");
  grad.addColorStop(1, "rgba(9,13,22,0.95)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Extra image layer
const extraToDraw = posterExtraImg;
if (extraToDraw) {
  drawLayerImg(ctx, extraToDraw, canvas.width / 2, canvas.height / 2, 420, "extra");
}

  // Outer Frame
  if (frame === "solid") {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(36, 36, canvas.width - 72, canvas.height - 72);
  } else if (frame === "double") {
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(30, 30, canvas.width - 60, canvas.height - 60);
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, canvas.width - 96, canvas.height - 96);
  }

  if (tpl === "banner") {
    ctx.fillStyle = "rgba(9,13,22,0.88)";
    ctx.fillRect(40, canvas.height - 400, canvas.width - 80, 360);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(40, canvas.height - 400);
    ctx.lineTo(canvas.width - 40, canvas.height - 400);
    ctx.stroke();
  } else if (tpl === "split") {
    ctx.fillStyle = "rgba(15,23,42,0.92)";
    ctx.fillRect(40, canvas.height - 460, canvas.width - 80, 420);
  }

  const isSolo = currentPosterGig && (currentPosterGig.act === "Doulton Gill" || currentPosterGig.act === "Danny Shade");
  const shadesObj = logos.find((l) => l.id === $("posterShadesLogo").value);
  const soloObj = logos.find((l) => l.id === $("posterSoloLogo").value);
  const venueObj = logos.find((l) => l.id === $("posterVenueLogo").value);

  const [shadesImg, soloImg, venueImg] = await Promise.all([
    loadImg(shadesObj?.dataUrl),
    loadImg(soloObj?.dataUrl),
    loadImg(venueObj?.dataUrl)
  ]);

  ctx.textAlign = "center";
  ctx.shadowColor = "rgba(0,0,0,0.85)";
  ctx.shadowBlur = 12;

  const topY = tpl === "split" ? 130 : 120;
  if ($("showPresents").checked) {
    drawLayerText(ctx, "THE SHADES PRESENTS", canvas.width / 2, topY, 28, font, "bold", accent, 920, useOutline, "presents");
  }

  // Logos controlled by layerStat
const shadesToDraw = shadesImg;
   const soloToDraw = soloImg;
   const venueToDraw = venueImg;
  if (shadesToDraw) {
    drawLayerImg(ctx, shadesToDraw, canvas.width / 2, isSolo ? topY + 85 : topY + 130, isSolo ? 190 : 440, "shades");
  }
  if (isSolo && soloToDraw) {
    drawLayerImg(ctx, soloToDraw, canvas.width / 2, topY + 260, 440, "solo");
  }
  if (venueToDraw) {
    drawLayerImg(ctx, venueToDraw, canvas.width / 2, canvas.height - 500, 210, "venue");
  }

  // Headline text (blank = hidden)
  const headlineText = $("posterHeadline").value.trim();
  if (headlineText && !(isSolo && soloImg)) {
    drawLayerText(ctx, headlineText, canvas.width / 2, topY + 290, 84, font, "900", headlineColor, 920, useOutline, "headline");
  }

  if ($("showLiveTag").checked) {
    drawLayerText(ctx, "LIVE IN CONCERT", canvas.width / 2, topY + 370, 34, font, "bold", "#ffffff", 920, useOutline, "liveTag");
  }

  // Entry price pill badge controlled by layerState.entry
  if (entryBadge) {
    const st = layerState.entry;
   const fSize = Math.max(12, Math.round(28 * st.scale));
    ctx.save();
    ctx.globalAlpha = st.opacity;
    ctx.shadowBlur = 0;
    ctx.font = "900 " + fSize + "px " + font;
    const bw = Math.max(200 * st.scale, ctx.measureText(entryBadge).width + 56 * st.scale);
    const bh = 56 * st.scale;
    const bx = (canvas.width - bw) / 2 + st.x;
    const by = canvas.height - 430 + st.y;
    ctx.fillStyle = accent;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = "#090d16";
    ctx.fillText(entryBadge, canvas.width / 2 + st.x, by + bh * 0.68);
    ctx.restore();
  }

  // Venue, Date & Tagline text layers
  const venueText = $("posterVenueText").value.trim();
  if (venueText) {
    drawLayerText(ctx, venueText.toUpperCase(), canvas.width / 2, canvas.height - 290, 46, font, "900", subColor, 920, useOutline, "venueText");
  }

  const dateText = $("posterDateText").value.trim();
  if (dateText) {
    drawLayerText(ctx, dateText, canvas.width / 2, canvas.height - 210, 36, font, "bold", "#ffffff", 920, useOutline, "dateText");
  }

  const tagText = $("posterTagline").value.trim();
  if (tagText) {
    drawLayerText(ctx, tagText, canvas.width / 2, canvas.height - 88, 26, font, "bold", "#cbd5e1", 920, useOutline, "tagline");
  }
  ctx.shadowBlur = 0;
}

$("btnDownloadPoster").addEventListener("click", () => {
  const link = document.createElement("a");
  link.download = `${($("posterHeadline").value || "The-Shades").replace(/\s+/g, "-")}-Poster.png`;
  link.href = $("posterCanvas").toDataURL("image/png");
  link.click();
});

$("btnSharePoster").addEventListener("click", () => {
  $("posterCanvas").toBlob(async (blob) => {
    const file = new File([blob], "The-Shades-Poster.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: $("posterHeadline").value });
    } else {
      alert("Direct sharing isn't supported on this browser — use Download PNG instead.");
    }
  });
});

$("btnCopyCaption").addEventListener("click", () => {
  const entry = $("posterEntryBadge").value.trim();
  const caption = [
    $("posterHeadline").value.trim() ? `🎶 ${$("posterHeadline").value.trim()} LIVE!` : "",
    $("posterVenueText").value.trim() ? `📍 ${$("posterVenueText").value.trim()}` : "",
    $("posterDateText").value.trim() ? `🗓 ${$("posterDateText").value.trim()}` : "",
    entry ? `🎟 ${entry}` : "",
    $("posterTagline").value.trim() ? `📞 ${$("posterTagline").value.trim()}` : ""
  ].filter(Boolean).join("\n");
  navigator.clipboard.writeText(caption).then(() => alert("Social caption copied!"));
});
// === REMOVE BACKGROUND TOOL & MOUSE WHEEL RESIZE ===
const bgRemovedOverrides = {};

function removeSolidBackground(img, tolerance = 45) {
  return new Promise((resolve, reject) => {
    try {
      const c = document.createElement("canvas");
      c.width = img.naturalWidth || img.width;
      c.height = img.naturalHeight || img.height;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, c.width, c.height);
      const d = imgData.data;
      const w = c.width;
      const h = c.height;

      const corners = [
        [0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]
      ]
        .map(([px, py]) => {
          const i = (py * w + px) * 4;
          return [d[i], d[i + 1], d[i + 2], d[i + 3]];
        })
        .filter((px) => px[3] > 20);

      const bgTargets = corners.length > 0 ? corners : [[255, 255, 255, 255]];

      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] === 0) continue;
        const r = d[i], g = d[i + 1], b = d[i + 2];
        for (const [cr, cg, cb] of bgTargets) {
          if (Math.hypot(r - cr, g - cg, b - cb) <= tolerance) {
            d[i + 3] = 0;
            break;
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      const out = new Image();
      out.onload = () => resolve(out);
      out.onerror = () => reject(new Error("Could not rebuild image."));
      out.src = c.toDataURL("image/png");
    } catch (err) {
      reject(err);
    }
  });
}

async function getPosterImageForKey(key) {
  if (bgRemovedOverrides[key]) return bgRemovedOverrides[key];
  if (key === "bg") return posterBgImg;
  if (key === "extra") return posterExtraImg;
  const selId =
    key === "shades"
      ? $("posterShadesLogo")?.value
      : key === "solo"
      ? $("posterSoloLogo")?.value
      : $("posterVenueLogo")?.value;
  const obj = logos.find((l) => l.id === selId);
  return obj ? loadImg(obj.dataUrl) : null;
}

if ($("btnRemoveBg")) {
  $("btnRemoveBg").addEventListener("click", async () => {
    const key = $("bgRemoveTarget")?.value || "shades";
    const srcImg = await getPosterImageForKey(key);
    if (!srcImg) {
      alert("No image found for that target yet. Upload or select an image/logo first.");
      return;
    }
    try {
      const tol = Number($("bgRemoveTolerance")?.value || 45);
      bgRemovedOverrides[key] = await removeSolidBackground(srcImg, tol);
      renderPosterCanvas(false);
    } catch (err) {
      alert("Background removal failed (image may be blocked by CORS): " + err.message);
    }
  });
}

if ($("btnRestoreBg")) {
  $("btnRestoreBg").addEventListener("click", () => {
    const key = $("bgRemoveTarget")?.value || "shades";
    delete bgRemovedOverrides[key];
    renderPosterCanvas(false);
  });
}

if ($("posterCanvas")) {
  $("posterCanvas").addEventListener("wheel", (ev) => {
    ev.preventDefault();
    const key = $("posterLayerSelect").value;
    const step = ev.deltaY < 0 ? 0.05 : -0.05;
    layerState[key].scale = Math.max(0.2, Math.min(2.5, Number((layerState[key].scale + step).toFixed(2))));
    syncLayerSliders();
    renderPosterCanvas(true);
  }, { passive: false });
}
