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
let appSettings = {
  bizName: "The Shades Live Music & Production",
  phone: "",
  email: "doultonrobson@gmail.com",
  bank: "",
  accHolder: "",
  accNum: "",
  fuelRate: 3.2,
  terms: "A 50% booking deposit confirms and locks your event date. Balance is payable on or before the performance date via EFT or Cash."
};

let unsubPrivate = null;
let unsubInquiries = null;
let unsubVenues = null;
let unsubLogos = null;
let unsubComments = null;

// DOM HELPERS
const \$ = (id) => document.getElementById(id);
const fmtZAR = (n) => "R " + Number(n || 0).toLocaleString("en-ZA", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
const todayISO = () => new Date().toISOString().split("T")[0];

// AUTH FLOW (Popup with double-click lock to prevent auth/cancelled-popup-request)
\$("btnGoogleLogin").addEventListener("click", async () => {
  if (isSigningIn) return;
  isSigningIn = true;
  const btn = \$("btnGoogleLogin");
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

\$("btnLogout").addEventListener("click", () => signOut(auth));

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
  const badge = \$("userRoleBadge");
  if (isBand) {
    badge.textContent = bandIdentity.name;
    badge.className = "role-pill band";
    \$("btnGoogleLogin").classList.add("hidden");
    \$("btnLogout").classList.remove("hidden");
    \$("bandNav").classList.remove("hidden");
    \$("guestBanner").classList.add("hidden");
    \$("btnNewGigCal").classList.remove("hidden");
  } else {
    badge.textContent = "Guest View";
    badge.className = "role-pill guest";
    \$("btnGoogleLogin").classList.remove("hidden");
    \$("btnLogout").classList.add("hidden");
    \$("bandNav").classList.add("hidden");
    \$("guestBanner").classList.remove("hidden");
    \$("btnNewGigCal").classList.add("hidden");
    switchTab("calendarTab");
  }
}

function cleanupBandListeners() {
  [unsubPrivate, unsubInquiries, unsubVenues, unsubLogos].forEach((u) => u && u());
  privateGigs = [];
  inquiries = [];
  \$("bandAlertBar").classList.add("hidden");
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
  btn.addEventListener("click", () => \$(btn.dataset.close).classList.add("hidden"));
});

// REALTIME LISTENERS
function listenPublicSchedule() {
  onSnapshot(collection(db, "public_schedule"), (snap) => {
    publicEvents = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderCalendar();
    if (!isBand) renderUpcomingPublic();
  });
}

function listenBandData() {
  unsubPrivate = onSnapshot(query(collection(db, "gigs"), orderBy("date", "asc")), (snap) => {
    privateGigs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderCalendar();
    renderUpcomingBand();
    renderPipeline();
    updateAlerts();
  });

  unsubInquiries = onSnapshot(query(collection(db, "inquiries"), orderBy("createdAt", "desc")), (snap) => {
    inquiries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderInquiries();
    updateAlerts();
  });

  unsubVenues = onSnapshot(query(collection(db, "venues"), orderBy("name", "asc")), (snap) => {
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

  const fBadge = \$("followupBadge");
  fBadge.textContent = dueFollowUps.length;
  fBadge.classList.toggle("hidden", dueFollowUps.length === 0);

  const iBadge = \$("inquiryBadge");
  iBadge.textContent = newInqs.length;
  iBadge.classList.toggle("hidden", newInqs.length === 0);

  const alertBar = \$("bandAlertBar");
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
\$("prevMonth").addEventListener("click", () => { viewDate.setMonth(viewDate.getMonth() - 1); renderCalendar(); });
\$("nextMonth").addEventListener("click", () => { viewDate.setMonth(viewDate.getMonth() + 1); renderCalendar(); });
\$("actFilter").addEventListener("change", renderCalendar);

function getActClass(act) {
  if (act === "The Shades") return "pill-shades";
  if (act === "Doulton Gill") return "pill-doulton";
  if (act === "Danny Shade") return "pill-danny";
  return "pill-blocked";
}

function renderCalendar() {
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  \$("currentMonthLabel").textContent = viewDate.toLocaleDateString("en-ZA", { month: "long", year: "numeric" });

  const firstDay = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const filterAct = \$("actFilter").value;
  const source = isBand ? privateGigs.filter((g) => g.status !== "Cancelled") : publicEvents;
  const today = todayISO();

  const grid = \$("calendarGrid");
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
        else openGuestInquiry(iso);
      });
      cell.appendChild(pill);
    });

    cell.addEventListener("click", () => {
      if (isBand) openGigModal(null, iso);
      else openGuestInquiry(iso);
    });

    grid.appendChild(cell);
  }
}

function renderUpcomingPublic() {
  const today = todayISO();
  const list = publicEvents
    .filter((e) => e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 15);

  const el = \$("upcomingList");
  if (list.length === 0) {
    el.innerHTML = `<div class="card muted">No public dates listed yet. Tap any date above to inquire!</div>`;
    return;
  }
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

function renderUpcomingBand() {
  const today = todayISO();
  const list = privateGigs.filter((g) => g.date >= today && g.status !== "Cancelled").slice(0, 12);
  const el = \$("upcomingList");
  if (list.length === 0) {
    el.innerHTML = `<div class="card muted">No upcoming gigs logged yet. Click "+ Add Gig / Block" to start.</div>`;
    return;
  }
  el.innerHTML = list.map((g) => renderGigCardHTML(g)).join("");
  bindGigCardEvents(el);
}

// PIPELINE & CRM RENDERING
\$("statusFilter").addEventListener("change", renderPipeline);
\$("searchGigs").addEventListener("input", renderPipeline);

function renderPipeline() {
  const filter = \$("statusFilter").value;
  const term = \$("searchGigs").value.toLowerCase().trim();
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

  const el = \$("pipelineList");
  if (filtered.length === 0) {
    el.innerHTML = `<div class="card muted">No leads or gigs match this filter.</div>`;
    return;
  }
  el.innerHTML = filtered.map((g) => renderGigCardHTML(g)).join("");
  bindGigCardEvents(el);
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
            ${isDue ? `<span class="tag tag-due">Follow-Up Due: ${g.followUpDate}</span>` : ""} ${g.client ? ` • Client: ${g.client}` : ""}
          </div>
        </div>
        <div style="text-align:right">
          <strong>${fmtZAR(g.fee)}</strong>
          <div class="card-meta">Net: ${fmtZAR(net)}</div>
        </div>
      </div>
      ${g.notes ? `<div class="card-meta">${g.notes.slice(0, 140)}${g.notes.length > 140 ? "..." : ""}</div>` : ""}
      <div class="card-actions">
        <button class="btn btn-gold btn-sm" data-edit-gig="${g.id}">Open / Edit</button>
        ${waNum ? `<a class="btn btn-ghost btn-sm" href="https://wa.me/\${waNum}" target="_blank">WhatsApp</a>` : ""}
        ${g.phone ? `<a class="btn btn-ghost btn-sm" href="tel:\${g.phone}">Call</a>` : ""}
        ${g.status === "Booked" ? `<button class="btn btn-outline btn-sm" data-inv-gig="\${g.id}">Invoice</button>` : ""}
        ${g.status === "Booked" ? `<button class="btn btn-outline btn-sm" data-pos-gig="\${g.id}">Poster</button>` : ""}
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

// GIG EDITOR & PERMISSION ENFORCEMENT
\$("btnNewGigCal").addEventListener("click", () => openGigModal(null, todayISO()));
\$("btnNewGigPipe").addEventListener("click", () => openGigModal(null, todayISO()));

function canEditGig(gig) {
  if (!gig) return true;
  if (gig.act === "The Shades") return true;
  if (gig.act === "Doulton Gill" && bandIdentity.short === "Doulton") return true;
  if (gig.act === "Danny Shade" && bandIdentity.short === "Danny") return true;
  if (gig.act === "Unavailable" && gig.ownerEmail === currentUser.email) return true;
  return false;
}

function openGigModal(gig = null, presetDate = "") {
  \$("gigForm").reset();
  \$("gigId").value = gig ? gig.id : "";
  \$("gigModalTitle").textContent = gig ? `${gig.venue || "Gig"} (${gig.act})` : "New Lead / Gig / Block";

  const editable = canEditGig(gig);
  \$("gigFieldset").disabled = !editable;
  \$("readOnlyNotice").classList.toggle("hidden", editable);
  \$("btnSaveGig").classList.toggle("hidden", !editable);
  \$("btnDeleteGig").classList.toggle("hidden", !gig || !editable);

  if (gig && gig.lastEditedBy) {
    \$("auditTrailBanner").textContent = `Last updated by ${gig.lastEditedBy} on ${gig.lastEditedAt || ""}`;
    \$("auditTrailBanner").classList.remove("hidden");
  } else {
    \$("auditTrailBanner").classList.add("hidden");
  }

  if (gig) {
    \$("gigAct").value = gig.act || "The Shades";
    \$("gigStatus").value = gig.status || "Lead";
    \$("gigDate").value = gig.date || "";
    \$("gigVenue").value = gig.venue || "";
    \$("gigArea").value = gig.area || "";
    \$("gigPublicPrivacy").value = gig.publicPrivacy || "show_venue";
    \$("gigClient").value = gig.client || "";
    \$("gigPhone").value = gig.phone || "";
    \$("gigFollowUp").value = gig.followUpDate || "";
    \$("gigLoadIn").value = gig.loadIn || "";
    \$("gigStartTime").value = gig.startTime || "";
    \$("gigDuration").value = gig.duration || "";
    \$("finFee").value = gig.fee || 0;
    \$("finDeposit").value = gig.deposit || 0;
    \$("finDepositPaid").value = gig.depositPaid || "No";
    \$("finPayMethod").value = gig.payMethod || "EFT";
    \$("finKm").value = gig.km || 0;
    \$("finFuel").value = gig.fuel || 0;
    \$("finSoundType").value = gig.soundType || "Own JBL Rig";
    \$("finSoundCost").value = gig.soundCost || 0;
    \$("finTolls").value = gig.tolls || 0;
    \$("finOtherCost").value = gig.otherCost || 0;
    \$("finSplitPct").value = gig.splitPct ?? 50;
    \$("gigNotes").value = gig.notes || "";

    const isBooked = gig.status === "Booked";
    \$("btnOpenInvoice").classList.toggle("hidden", !isBooked);
    \$("btnOpenPoster").classList.toggle("hidden", !isBooked);
    \$("btnOpenInvoice").onclick = () => openInvoiceModal(gig);
    \$("btnOpenPoster").onclick = () => openPosterModal(gig);

    \$("commentsSection").classList.remove("hidden");
    listenComments(gig.id);
  } else {
    \$("gigAct").value = "The Shades";
    \$("gigDate").value = presetDate;
    \$("btnOpenInvoice").classList.add("hidden");
    \$("btnOpenPoster").classList.add("hidden");
    \$("commentsSection").classList.add("hidden");
  }

  recalcLiveFinancials();
  \$("gigModal").classList.remove("hidden");
}

// LIVE ZAR FINANCIAL & FUEL CALCULATIONS
["finFee", "finDeposit", "finDepositPaid", "finKm", "finFuel", "finSoundCost", "finTolls", "finOtherCost", "finSplitPct", "gigAct"].forEach((id) => {
  \$(id).addEventListener("input", () => {
    if (id === "finKm") {
      const est = Math.round(Number(\$("finKm").value || 0) * Number(appSettings.fuelRate || 3.2));
      \$("fuelHint").textContent = `(Est: R${est})`;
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
  const fee = Number(\$("finFee").value || 0);
  const dep = Number(\$("finDeposit").value || 0);
  const depPaid = \$("finDepositPaid").value === "Yes";
  const net = fee - (Number($("finFuel").value \vert{}\vert{} 0) + Number($("finSoundCost").value || 0) + Number($("finTolls").value \vert{}\vert{} 0) + Number($("finOtherCost").value || 0));
  const bal = depPaid ? Math.max(0, fee - dep) : fee;

  \$("calcNetProfit").textContent = `Net Profit: ${fmtZAR(net)}`;
  \$("calcBalanceDue").textContent = `Balance Due: ${fmtZAR(bal)}`;

  if (\$("gigAct").value === "The Shades") {
    const pct = Number(\$("finSplitPct").value || 50) / 100;
    \$("calcDuoSplit").textContent = `Doulton: ${fmtZAR(net * pct)} | Danny: ${fmtZAR(net * (1 - pct))}`;
  } else {
    \$("calcDuoSplit").textContent = "";
  }
}

// SAVE GIG + SYNC TO PUBLIC SCHEDULE
\$("gigForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = \$("gigId").value || doc(collection(db, "gigs")).id;
  const existing = privateGigs.find((x) => x.id === id);

  const dateVal = \$("gigDate").value;
  const actVal = \$("gigAct").value;
  const statusVal = \$("gigStatus").value;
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
    venue: \$("gigVenue").value.trim(),
    area: \$("gigArea").value.trim(),
    publicPrivacy: \$("gigPublicPrivacy").value,
    client: \$("gigClient").value.trim(),
    phone: \$("gigPhone").value.trim(),
    followUpDate: \$("gigFollowUp").value,
    loadIn: \$("gigLoadIn").value.trim(),
    startTime: \$("gigStartTime").value,
    duration: \$("gigDuration").value.trim(),
    fee: Number(\$("finFee").value || 0),
    deposit: Number(\$("finDeposit").value || 0),
    depositPaid: \$("finDepositPaid").value,
    payMethod: \$("finPayMethod").value,
    km: Number(\$("finKm").value || 0),
