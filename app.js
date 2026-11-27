
// ==========================================
// WHAT IF? — X BUSANA 3
// SUPABASE CONFIGURATION
// ==========================================

const SUPABASE_URL = "https://yzdnllvrypjnfiaskjrq.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_EUe0873R0qFnkeDhb662bA_FItmMGEW";

const configured = SUPABASE_URL.startsWith("https://") && !SUPABASE_ANON_KEY.startsWith("PASTE_");
const db = configured ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const $ = (id) => document.getElementById(id);

let currentUser = null;
let profile = null;
let classInfo = null;
let channel = null;

function toast(message) {
  const el = $("toast");
  if (!el) return;
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove("show"), 3200);
}

function rupiah(value) {
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0
  }).format(Number(value || 0));
}

function dateText(value) {
  return new Date(value).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));
}

function isTreasurer() {
  return ["treasurer", "admin", "president"].includes(profile?.role);
}

function showAuth(tab = "login") {
  $("authView").classList.remove("hidden");
  $("appView").classList.add("hidden");

  document.querySelectorAll("[data-auth-tab]").forEach(b => {
    b.classList.toggle("active", b.dataset.authTab === tab);
  });

  $("loginForm").classList.toggle("hidden", tab !== "login");
  $("signupForm").classList.toggle("hidden", tab !== "signup");
}

function showApp() {
  $("authView").classList.add("hidden");
  $("appView").classList.remove("hidden");

  $("userName").textContent = profile.full_name;
  $("userRole").textContent = profile.role;
  $("userAvatar").textContent = profile.full_name.trim().charAt(0).toUpperCase();

  $("treasurerPanel").classList.toggle("hidden", !isTreasurer());
}

function setPage(page) {
  document.querySelectorAll(".page").forEach(p => {
    p.classList.toggle("active", p.id === `page-${page}`);
  });

  document.querySelectorAll(".nav-link").forEach(b => {
    b.classList.toggle("active", b.dataset.page === page);
  });

  $("pageTitle").textContent = ({
    overview: "Overview",
    scenarios: "Simulasi",
    finance: "Kas kelas"
  })[page];

  if (page === "finance") loadFinance();
  if (page === "scenarios") loadScenarios();
}

async function loadProfile() {
  const { data, error } = await db
    .from("profiles")
    .select("*")
    .eq("id", currentUser.id)
    .single();

  if (error) throw error;

  profile = data;

  const { data: cls, error: classError } = await db
    .from("classes")
    .select("*")
    .eq("id", profile.class_id)
    .single();

  if (classError) throw classError;

  classInfo = cls;
}

async function boot() {
  if (!configured) {
    showAuth();
    toast("Supabase belum dikonfigurasi.");
    return;
  }

  const { data: { session } } = await db.auth.getSession();

  if (!session) return showAuth();

  currentUser = session.user;

  try {
    await loadProfile();
    showApp();
    await refreshAll();
    subscribeRealtime();
  } catch (e) {
    console.error(e);
    toast("Akun belum terhubung ke kelas. Periksa konfigurasi database.");
  }
}

async function refreshAll() {
  await Promise.all([
    loadFinance(),
    loadScenarios()
  ]);
}

// ==========================================
// KAS KELAS
// ==========================================

async function loadFinance() {
  if (!profile) return;

  const [
    summaryRes,
    progressRes,
    transactionsRes,
    myPaymentsRes
  ] = await Promise.all([
    db.rpc("get_fund_summary", {
      p_class_id: profile.class_id
    }),

    db.rpc("get_payment_progress", {
      p_class_id: profile.class_id
    }),

    db.from("fund_transactions")
      .select("*")
      .eq("class_id", profile.class_id)
      .order("created_at", { ascending: false })
      .limit(30),

    db.from("student_payments")
      .select("*")
      .eq("student_id", currentUser.id)
      .order("created_at", { ascending: false })
      .limit(20)
  ]);

  for (const r of [
    summaryRes,
    progressRes,
    transactionsRes,
    myPaymentsRes
  ]) {
    if (r.error) {
      console.error(r.error);
      toast("Gagal memuat sebagian data kas.");
      return;
    }
  }

  const s = Array.isArray(summaryRes.data)
    ? summaryRes.data[0]
    : summaryRes.data;

  const p = Array.isArray(progressRes.data)
    ? progressRes.data[0]
    : progressRes.data;

  const income = Number(s?.income || 0);
  const expense = Number(s?.expense || 0);
  const balance = income - expense;

  $("financeBalance").textContent = rupiah(balance);
  $("financeIncome").textContent = rupiah(income);
  $("financeExpense").textContent = rupiah(expense);
  $("overviewBalance").textContent = rupiah(balance);

  const paid = Number(p?.paid_count || 0);
  const total = Number(p?.student_count || 0);

  $("financeProgress").textContent = `${paid} / ${total}`;
  $("overviewPaid").textContent = `${paid} / ${total}`;

  $("financePercent").textContent =
    `${total ? Math.round(paid / total * 100) : 0}% pembayaran terverifikasi`;

  $("financeUpdated").textContent =
    `Diperbarui ${new Date().toLocaleTimeString("id-ID", {
      hour: "2-digit",
      minute: "2-digit"
    })}`;

  renderTransactions(transactionsRes.data || []);
  renderMyPayments(myPaymentsRes.data || []);

  if (isTreasurer()) await loadPendingPayments();
}

function renderTransactions(rows) {
  $("transactionList").innerHTML = rows.length
    ? rows.map(t => `
      <div class="transaction-row">
        <div>
          <strong>${esc(t.description)}</strong>
          <small>
            ${dateText(t.created_at)} ·
            ${t.type === "income" ? "Pemasukan" : "Pengeluaran"}
          </small>
        </div>
        <span class="amount ${t.type}">
          ${t.type === "income" ? "+" : "−"}${rupiah(t.amount)}
        </span>
      </div>
    `).join("")
    : '<div class="empty">Belum ada transaksi kas.</div>';
}

function renderMyPayments(rows) {
  $("myPayments").innerHTML = rows.length
    ? rows.map(p => `
      <div class="payment-row">
        <div>
          <strong>${esc(p.period_label)} · ${rupiah(p.amount)}</strong>
          <small>
            ${dateText(p.created_at)}
            ${p.note ? " · " + esc(p.note) : ""}
          </small>
        </div>
        <span class="status ${esc(p.status)}">
          ${statusLabel(p.status)}
        </span>
      </div>
    `).join("")
    : '<div class="empty">Belum ada konfirmasi pembayaran.</div>';
}

function statusLabel(s) {
  return ({
    pending: "Menunggu",
    approved: "Terverifikasi",
    rejected: "Ditolak"
  })[s] || s;
}

async function loadPendingPayments() {
  const { data, error } = await db
    .from("student_payments")
    .select("*, profiles!student_payments_student_id_fkey(full_name)")
    .eq("class_id", profile.class_id)
    .eq("status", "pending")
    .order("created_at");

  if (error) {
    console.error(error);
    return;
  }

  $("pendingPayments").innerHTML = data.length
    ? data.map(p => `
      <div class="payment-row">
        <div>
          <strong>
            ${esc(p.profiles?.full_name || "Siswa")} ·
            ${rupiah(p.amount)}
          </strong>
          <small>
            ${esc(p.period_label)}
            ${p.note ? " · " + esc(p.note) : ""}
          </small>
        </div>
        <div class="action-group">
          <button
            class="mini-action approve"
            data-payment-action="approve"
            data-id="${p.id}">
            Sahkan
          </button>
          <button
            class="mini-action"
            data-payment-action="reject"
            data-id="${p.id}">
            Tolak
          </button>
        </div>
      </div>
    `).join("")
    : '<div class="empty">Tidak ada konfirmasi menunggu.</div>';
}

// ==========================================
// WHAT IF? / SKENARIO
// ==========================================

async function loadScenarios() {
  if (!profile) return;

  const { data, error } = await db
    .from("scenarios")
    .select("*, profiles!scenarios_created_by_fkey(full_name), votes(id, option_key, user_id)")
    .eq("class_id", profile.class_id)
    .eq("status", "published")
    .order("created_at", { ascending: false })
    .limit(50);

  if (error) {
    console.error(error);
    $("scenarioList").innerHTML =
      '<div class="empty">Gagal memuat skenario.</div>';
    return;
  }

  $("overviewScenarios").textContent = data.length;

  $("scenarioList").innerHTML = data.length
    ? data.map(renderScenario).join("")
    : '<div class="empty">Belum ada skenario. Jadilah yang pertama membuatnya.</div>';

  $("latestScenarios").innerHTML = data.length
    ? data.slice(0, 3).map(renderScenario).join("")
    : '<div class="empty">Belum ada skenario.</div>';
}

function renderScenario(s) {
  const opts = s.options || [];
  const votes = s.votes || [];
  const myVote = votes.find(v => v.user_id === currentUser.id);
  const total = votes.length;

  const optionButtons = opts.map((o, i) => {
    const count = votes.filter(v => v.option_key === String(i)).length;
    const pct = total ? Math.round(count / total * 100) : 0;

    return `
      <div>
        <button
          class="option-btn ${myVote?.option_key === String(i) ? "selected" : ""}"
          data-vote="${s.id}"
          data-option="${i}"
          ${myVote ? "disabled" : ""}>
          ${esc(o)}
        </button>

        ${myVote ? `
          <div class="result-line">
            <span>${esc(o)}</span>
            <span class="bar"><i style="width:${pct}%"></i></span>
            <b>${pct}%</b>
          </div>
        ` : ""}
      </div>
    `;
  }).join("");

  return `
    <article class="scenario-card">
      <div class="scenario-top">
        <div>
          <h3>${esc(s.title)}</h3>
          <p>${esc(s.description)}</p>
          <div class="scenario-meta">
            Oleh ${esc(s.profiles?.full_name || "Siswa")} ·
            ${dateText(s.created_at)} · ${total} suara
          </div>
        </div>
      </div>

      <div class="options">${optionButtons}</div>

      ${myVote
        ? '<p class="scenario-meta">Pilihanmu sudah tercatat.</p>'
        : ""}
    </article>
  `;
}

async function createScenario(e) {
  e.preventDefault();

  const options = [
    $("optionA").value,
    $("optionB").value,
    $("optionC").value,
    $("optionD").value
  ].map(x => x.trim()).filter(Boolean);

  if (options.length < 2) {
    return toast("Masukkan minimal dua pilihan.");
  }

  const payload = {
    class_id: profile.class_id,
    created_by: currentUser.id,
    title: $("scenarioTitle").value.trim(),
    description: $("scenarioDescription").value.trim(),
    options,
    status: "published"
  };

  const { error } = await db
    .from("scenarios")
    .insert(payload);

  if (error) return toast(error.message);

  $("scenarioForm").reset();
  $("scenarioComposer").classList.add("hidden");

  toast("Skenario berhasil dipublikasikan.");
  loadScenarios();
}

async function vote(scenarioId, optionKey) {
  const { error } = await db
    .from("votes")
    .insert({
      scenario_id: scenarioId,
      user_id: currentUser.id,
      option_key: String(optionKey)
    });

  if (error) {
    return toast(
      error.code === "23505"
        ? "Kamu sudah memilih skenario ini."
        : error.message
    );
  }

  toast("Pilihanmu berhasil dicatat.");
  loadScenarios();
}

// ==========================================
// KONFIRMASI PEMBAYARAN
// ==========================================

async function submitPayment(e) {
  e.preventDefault();

  const amount = Number($("paymentAmount").value);

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return toast("Nominal pembayaran tidak valid.");
  }

  const { error } = await db
    .from("student_payments")
    .insert({
      class_id: profile.class_id,
      student_id: currentUser.id,
      amount,
      period_label: $("paymentPeriod").value.trim(),
      note: $("paymentNote").value.trim() || null
    });

  if (error) return toast(error.message);

  $("paymentForm").reset();

  toast("Konfirmasi terkirim. Menunggu verifikasi bendahara.");
  loadFinance();
}

// ==========================================
// TRANSAKSI BENDAHARA
// ==========================================

async function createTransaction(e) {
  e.preventDefault();

  if (!isTreasurer()) {
    return toast("Akses bendahara diperlukan.");
  }

  const amount = Number($("transactionAmount").value);

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return toast("Nominal tidak valid.");
  }

  const { error } = await db
    .from("fund_transactions")
    .insert({
      class_id: profile.class_id,
      created_by: currentUser.id,
      type: $("transactionType").value,
      amount,
      description: $("transactionDescription").value.trim()
    });

  if (error) return toast(error.message);

  $("transactionForm").reset();

  toast("Transaksi berhasil dicatat.");
  loadFinance();
}

async function paymentAction(id, action) {
  if (!isTreasurer()) return;

  const { error } = await db
    .from("student_payments")
    .update({
      status: action === "approve" ? "approved" : "rejected",
      verified_by: currentUser.id,
      verified_at: new Date().toISOString()
    })
    .eq("id", id)
    .eq("status", "pending");

  if (error) return toast(error.message);

  toast(
    action === "approve"
      ? "Pembayaran disahkan."
      : "Konfirmasi ditolak."
  );

  loadFinance();
}

// ==========================================
// REALTIME DATABASE
// ==========================================

function subscribeRealtime() {
  if (channel) db.removeChannel(channel);

  channel = db
    .channel("class-live-" + profile.class_id)

    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "scenarios",
      filter: `class_id=eq.${profile.class_id}`
    }, loadScenarios)

    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "votes"
    }, loadScenarios)

    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "fund_transactions",
      filter: `class_id=eq.${profile.class_id}`
    }, loadFinance)

    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "student_payments",
      filter: `class_id=eq.${profile.class_id}`
    }, loadFinance)

    .subscribe();
}

// ==========================================
// LOGIN & REGISTER
// ==========================================

document.querySelectorAll("[data-auth-tab]").forEach(b => {
  b.addEventListener("click", () => showAuth(b.dataset.authTab));
});

$("loginForm").addEventListener("submit", async e => {
  e.preventDefault();

  if (!db) return toast("Supabase belum dikonfigurasi.");

  const { error } = await db.auth.signInWithPassword({
    email: $("loginEmail").value,
    password: $("loginPassword").value
  });

  if (error) return toast(error.message);

  currentUser = (await db.auth.getUser()).data.user;

  try {
    await loadProfile();
    showApp();
    await refreshAll();
    subscribeRealtime();
  } catch (err) {
    console.error(err);
    toast("Gagal memuat profil akun.");
  }
});

$("signupForm").addEventListener("submit", async e => {
  e.preventDefault();

  if (!db) return toast("Supabase belum dikonfigurasi.");

  const { data, error } = await db.auth.signUp({
    email: $("signupEmail").value,
    password: $("signupPassword").value,

    options: {
      data: {
        full_name: $("signupName").value.trim(),
        class_code: $("signupCode").value.trim().toUpperCase()
      }
    }
  });

  if (error) return toast(error.message);

  if (!data.session) {
    toast("Pendaftaran berhasil. Periksa email untuk verifikasi, lalu masuk.");
    showAuth("login");
    return;
  }

  currentUser = data.user;

  try {
    await loadProfile();
    showApp();
    await refreshAll();
    subscribeRealtime();
  } catch (err) {
    console.error(err);
    toast("Akun dibuat, tetapi profil kelas belum berhasil dimuat.");
  }
});

// ==========================================
// LOGOUT
// ==========================================

$("logoutBtn").addEventListener("click", async () => {
  if (db) await db.auth.signOut();

  currentUser = null;
  profile = null;

  if (channel) {
    await db.removeChannel(channel);
    channel = null;
  }

  showAuth();
});

// ==========================================
// NAVIGASI
// ==========================================

document.querySelectorAll("[data-page]").forEach(b => {
  b.addEventListener("click", () => setPage(b.dataset.page));
});

document.querySelectorAll("[data-go]").forEach(b => {
  b.addEventListener("click", () => setPage(b.dataset.go));
});

// ==========================================
// FORM & TOMBOL
// ==========================================

$("newScenarioBtn").addEventListener("click", () => {
  $("scenarioComposer").classList.remove("hidden");
});

$("closeComposer").addEventListener("click", () => {
  $("scenarioComposer").classList.add("hidden");
});

$("scenarioForm").addEventListener("submit", createScenario);

$("scenarioList").addEventListener("click", e => {
  const b = e.target.closest("[data-vote]");
  if (b) vote(b.dataset.vote, b.dataset.option);
});

$("latestScenarios").addEventListener("click", e => {
  const b = e.target.closest("[data-vote]");
  if (b) vote(b.dataset.vote, b.dataset.option);
});

$("paymentForm").addEventListener("submit", submitPayment);
$("transactionForm").addEventListener("submit", createTransaction);

$("pendingPayments").addEventListener("click", e => {
  const b = e.target.closest("[data-payment-action]");
  if (b) paymentAction(b.dataset.id, b.dataset.paymentAction);
});

// ==========================================
// START APPLICATION
// ==========================================

showAuth();
boot();
