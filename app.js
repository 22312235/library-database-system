document.addEventListener("DOMContentLoaded", () => {
  // ==============================
  //  SUPABASE CONFIG (EDIT THESE)
  // ==============================
  const SUPABASE_URL = "https://ujubelemipdzihqpewez.supabase.co";
  const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InVqdWJlbGVtaXBkemlocXBld2V6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA3NjA0OTYsImV4cCI6MjA4NjMzNjQ5Nn0.Y0QMJy9PM3j5z7cVnk7nTe3HTeqO4f63vogT9ZsYxhI";

  // 🔧 DEV MODE: keep true while testing so buttons never get disabled
  const DEV_MODE_ADMIN = true;

  // --- Safety checks ---
  if (!window.supabase || typeof window.supabase.createClient !== "function") {
    alert(
      "Supabase library is not loaded.\n\n" +
      "Fix: Make sure this line exists BEFORE app.js in index.html:\n" +
      '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>'
    );
    throw new Error("Supabase library missing (window.supabase not found).");
  }

  if (!SUPABASE_ANON_KEY || SUPABASE_ANON_KEY.includes("YOUR_NEW_SUPABASE_ANON_KEY")) {
    console.warn("⚠️ You did not paste your anon key yet.");
  }

  const supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

  const $ = (id) => document.getElementById(id);

  // ==============================
  //  STATE
  // ==============================
  const views = {
    home: $("view-home"),
    dashboard: $("view-dashboard"),
    books: $("view-books"),
    members: $("view-members"),
    borrow: $("view-borrow"),
  };

  const pageTitle = $("pageTitle");

  let BOOKS_CACHE = [];
  let BOOKS_FILTER = "all";

  let CURRENT_USER = null;
  let CURRENT_ROLE = DEV_MODE_ADMIN ? "admin" : "member"; // admin | member

  // ==============================
  //  NAVIGATION
  // ==============================
  function showView(key) {
    Object.values(views).forEach((v) => v?.classList?.add("hidden"));
    views[key]?.classList?.remove("hidden");

    if (!pageTitle) return;

    pageTitle.textContent =
      key === "home" ? "Home" :
      key === "dashboard" ? "Dashboard" :
      key === "books" ? "Books" :
      key === "members" ? "Members" : "Borrow / Return";
  }

  async function refreshCurrentView(key) {
    if (key === "home") await loadHome();
    if (key === "dashboard") await loadDashboard();
    if (key === "books") await loadBooks();
    if (key === "members") await loadMembers();
    if (key === "borrow") {
      await loadMembers();
      await loadBooks();
      await loadBorrows();
    }
  }

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      const key = btn.dataset.view;
      showView(key);
      await refreshCurrentView(key);
    });
  });

  // Quick jumps
  document.querySelectorAll("[data-jump]").forEach((a) => {
    a.addEventListener("click", async (e) => {
      e.preventDefault();
      const key = a.dataset.jump;

      document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
      document.querySelector(`.nav-btn[data-view="${key}"]`)?.classList.add("active");

      showView(key);
      await refreshCurrentView(key);
    });
  });

  // Global search routes to Books
  $("globalSearch")?.addEventListener("input", async () => {
    const txt = $("globalSearch").value.trim();

    if (views.books?.classList?.contains("hidden")) {
      document.querySelector(`.nav-btn[data-view="books"]`)?.click();
    }

    const bs = $("booksSearch");
    if (bs) {
      bs.value = txt;
      renderBooksGrid();
    }
  });

  // ==============================
  //  AUTH UI (dropdown)
  // ==============================
  function toggleAuthPanel(force) {
    const panel = $("authPanel");
    if (!panel) return;

    if (typeof force === "boolean") panel.classList.toggle("hidden", !force);
    else panel.classList.toggle("hidden");
  }

  $("userChipBtn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleAuthPanel();
  });

  document.addEventListener("click", () => toggleAuthPanel(false));

  $("authPanel")?.addEventListener("click", (e) => e.stopPropagation());

  $("loginBtn")?.addEventListener("click", async () => {
    const email = $("authEmail")?.value?.trim();
    const password = $("authPass")?.value?.trim();

    if (!email || !password) return alert("Enter email + password.");

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return alert(error.message);

    await refreshAuthUI();
    toggleAuthPanel(false);
    await loadHome();
  });

  $("signupBtn")?.addEventListener("click", async () => {
    const email = $("authEmail")?.value?.trim();
    const password = $("authPass")?.value?.trim();

    if (!email || !password) return alert("Enter email + password.");

    const { error } = await supabase.auth.signUp({ email, password });
    if (error) return alert(error.message);

    alert("Account created. Now login.");
  });

  $("logoutBtn")?.addEventListener("click", async () => {
    await supabase.auth.signOut();
    await refreshAuthUI();
    toggleAuthPanel(false);
  });

  async function loadMyRole() {
    if (DEV_MODE_ADMIN) {
      CURRENT_ROLE = "admin";
      return;
    }

    if (!CURRENT_USER) {
      CURRENT_ROLE = "member";
      return;
    }

    const { data, error } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", CURRENT_USER.id)
      .single();

    if (error) {
      CURRENT_ROLE = "member";
      return;
    }

    CURRENT_ROLE = data?.role || "member";
  }

  function applyRoleToUI() {
    const isAdmin = CURRENT_ROLE === "admin";

    if ($("saveBookBtn")) $("saveBookBtn").disabled = !isAdmin;
    if ($("saveMemberBtn")) $("saveMemberBtn").disabled = !isAdmin;
    if ($("openAddBook")) $("openAddBook").disabled = !isAdmin;
  }

  async function refreshAuthUI() {
    const { data: { user } } = await supabase.auth.getUser();
    CURRENT_USER = user || null;

    await loadMyRole();

    const chip = $("userChipText");
    const status = $("authStatus");

    if (CURRENT_USER) {
      const label = `${CURRENT_USER.email} • ${CURRENT_ROLE}`;
      if (chip) chip.textContent = label;
      if (status) status.textContent = `Logged in as ${CURRENT_USER.email} (role: ${CURRENT_ROLE})`;
    } else {
      if (chip) chip.textContent = DEV_MODE_ADMIN ? "Dev Admin Mode" : "Not logged in";
      if (status) status.textContent = DEV_MODE_ADMIN ? "Dev Admin Mode (no login needed)" : "Not logged in";
    }

    applyRoleToUI();
  }

  function requireAdmin() {
    if (DEV_MODE_ADMIN) return;
    if (CURRENT_ROLE !== "admin") {
      alert("Admin only.");
      throw new Error("Admin only");
    }
  }

  // ==============================
  //  HOME + DASHBOARD (counts)
  // ==============================
  async function getCounts() {
    const { count: booksCount, error: e1 } = await supabase
      .from("books")
      .select("*", { count: "exact", head: true });
    if (e1) throw e1;

    const { count: membersCount, error: e2 } = await supabase
      .from("members")
      .select("*", { count: "exact", head: true });
    if (e2) throw e2;

    const { count: borrowedNow, error: e3 } = await supabase
      .from("borrow_transactions")
      .select("*", { count: "exact", head: true })
      .is("return_date", null);
    if (e3) throw e3;

    let reservationsCount = "—";
    try {
      const { count } = await supabase
        .from("reservations")
        .select("*", { count: "exact", head: true });
      reservationsCount = count ?? "—";
    } catch (_) {}

    return {
      total_books: booksCount ?? 0,
      total_members: membersCount ?? 0,
      borrowed_now: borrowedNow ?? 0,
      total_reservations: reservationsCount,
    };
  }

  async function loadHome() {
    try {
      const data = await getCounts();
      if ($("statBooksHome")) $("statBooksHome").textContent = data.total_books ?? "—";
      if ($("statMembersHome")) $("statMembersHome").textContent = data.total_members ?? "—";
      if ($("statBorrowedHome")) $("statBorrowedHome").textContent = data.borrowed_now ?? "—";
    } catch (err) {
      console.error(err);
      alert(err.message || "Failed to load home stats.");
    }
  }

  async function loadDashboard() {
    try {
      const data = await getCounts();
      if ($("statBooks")) $("statBooks").textContent = data.total_books ?? "—";
      if ($("statMembers")) $("statMembers").textContent = data.total_members ?? "—";
      if ($("statBorrowed")) $("statBorrowed").textContent = data.borrowed_now ?? "—";
      if ($("statRes")) $("statRes").textContent = data.total_reservations ?? "—";
    } catch (err) {
      console.error(err);
      alert(err.message || "Failed to load dashboard.");
    }
  }

  // ==============================
  //  BOOKS
  // ==============================
  async function loadBooks() {
    const { data, error } = await supabase
      .from("books")
      .select("*")
      .order("book_id", { ascending: true });

    if (error) {
      console.error(error);
      return alert(error.message || "Failed to load books.");
    }

    BOOKS_CACHE = Array.isArray(data) ? data : [];
    renderBooksGrid();
    fillBorrowBookSelect();
  }

  function fillBorrowBookSelect() {
    const sel = $("borrowBook");
    if (!sel) return;

    sel.innerHTML = BOOKS_CACHE.map((b) => {
      const label = `${b.title} (copies: ${b.copiesAvailable})`;
      return `<option value="${b.book_id}">${esc(label)}</option>`;
    }).join("");
  }

  function renderBooksGrid() {
    const grid = $("booksGrid");
    if (!grid) return;

    const q = ($("booksSearch")?.value || "").trim().toLowerCase();

    let filtered = BOOKS_CACHE.filter((b) => {
      const hay = `${b.title ?? ""} ${b.ISBN ?? ""} ${b.yearPublished ?? ""}`.toLowerCase();
      return hay.includes(q);
    });

    if (BOOKS_FILTER === "available") {
      filtered = filtered.filter((b) => Number(b.copiesAvailable) > 0);
    } else if (BOOKS_FILTER === "low") {
      filtered = filtered.filter((b) => {
        const c = Number(b.copiesAvailable);
        return c > 0 && c <= 2;
      });
    }

    grid.innerHTML = "";

    const isAdmin = CURRENT_ROLE === "admin" || DEV_MODE_ADMIN;

    filtered.forEach((b) => {
      const copies = Number(b.copiesAvailable || 0);
      const stockClass = copies <= 2 ? "low" : "ok";
      const badgeText =
        copies <= 0 ? "Not Available" :
        copies <= 2 ? "Low Stock" : "Available";

      const coverUrl =
        "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?auto=format&fit=crop&w=400&q=60";

      const card = document.createElement("div");
      card.className = "book-card";

      card.innerHTML = `
        <div class="book-cover">
          <span class="badge">${badgeText}</span>
          <img src="${coverUrl}" alt="Book cover"/>
        </div>

        <div class="book-body">
          <div class="book-title">${esc(b.title)}</div>

          <div class="book-meta">
            <span>${esc(b.ISBN ?? "—")}</span>
            <span class="stock ${stockClass}">${copies} copies</span>
          </div>

          <div class="book-meta">
            <span>${esc(b.yearPublished ?? "—")}</span>
            <span class="muted">ID: ${esc(b.book_id)}</span>
          </div>

          <div class="book-actions">
            <button class="btn primary" onclick="quickBorrow(${b.book_id})">
              <i class="fa-solid fa-hand-holding"></i> Borrow
            </button>

            <button class="btn ghost" onclick="showBookDetails(${b.book_id})">
              <i class="fa-regular fa-eye"></i>
            </button>

            ${isAdmin ? `
              <button class="btn ghost" onclick="deleteBook(${b.book_id})">
                <i class="fa-solid fa-trash"></i>
              </button>
            ` : `
              <button class="btn ghost" disabled title="Admin only">
                <i class="fa-solid fa-trash"></i>
              </button>
            `}
          </div>
        </div>
      `;

      grid.appendChild(card);
    });
  }

  async function addBook() {
    requireAdmin();

    const title = $("bookTitle")?.value?.trim();
    const ISBN = $("bookIsbn")?.value?.trim() || null;
    const yearPublished = $("bookYear")?.value ? Number($("bookYear").value) : null;
    const copiesAvailable = $("bookCopies")?.value ? Number($("bookCopies").value) : 1;

    if (!title) return alert("Please enter book title.");

    const { error } = await supabase
      .from("books")
      .insert([{ title, ISBN, yearPublished, copiesAvailable }]);

    if (error) return alert(error.message || "Failed to add book.");

    if ($("bookTitle")) $("bookTitle").value = "";
    if ($("bookIsbn")) $("bookIsbn").value = "";
    if ($("bookYear")) $("bookYear").value = "";
    if ($("bookCopies")) $("bookCopies").value = "";

    await loadBooks();
    await loadDashboard();
    await loadHome();
  }

  async function deleteBook(id) {
    requireAdmin();

    if (!confirm("Delete this book?")) return;

    const { error } = await supabase
      .from("books")
      .delete()
      .eq("book_id", id);

    if (error) return alert(error.message || "Delete failed.");

    await loadBooks();
    await loadDashboard();
    await loadHome();
  }

  function showBookDetails(book_id) {
    const b = BOOKS_CACHE.find((x) => x.book_id === book_id);
    if (!b) return alert("Book not found.");

    alert(
      `Title: ${b.title}\n` +
      `ISBN: ${b.ISBN ?? "—"}\n` +
      `Year: ${b.yearPublished ?? "—"}\n` +
      `Copies Available: ${b.copiesAvailable ?? 0}\n` +
      `Book ID: ${b.book_id}`
    );
  }

  function quickBorrow(book_id) {
    document.querySelector(`.nav-btn[data-view="borrow"]`)?.click();
    const sel = $("borrowBook");
    if (sel) sel.value = String(book_id);
  }

  // ==============================
  //  MEMBERS
  // ==============================
  async function loadMembers() {
    const { data, error } = await supabase
      .from("members")
      .select("*")
      .order("member_id", { ascending: true });

    if (error) {
      console.error(error);
      return alert(error.message || "Failed to load members.");
    }

    const tbody = $("membersTbody");
    if (tbody) tbody.innerHTML = "";

    const isAdmin = CURRENT_ROLE === "admin" || DEV_MODE_ADMIN;

    (data || []).forEach((m) => {
      if (!tbody) return;

      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${esc(m.fullName)}</td>
        <td>${esc(m.email ?? "")}</td>
        <td>${esc(m.phone ?? "")}</td>
        <td>${esc(m.status ?? "")}</td>
        <td class="right">
          ${isAdmin ? `
            <button class="btn primary" onclick="deleteMember(${m.member_id})">
              <i class="fa-solid fa-trash"></i> Delete
            </button>
          ` : `
            <button class="btn primary" disabled title="Admin only">
              <i class="fa-solid fa-trash"></i> Delete
            </button>
          `}
        </td>
      `;
      tbody.appendChild(tr);
    });

    const sel = $("borrowMember");
    if (sel) {
      sel.innerHTML = (data || []).map((m) =>
        `<option value="${m.member_id}">${esc(m.fullName)}</option>`
      ).join("");
    }
  }

  async function addMember() {
    requireAdmin();

    const fullName = $("memberName")?.value?.trim();
    const email = $("memberEmail")?.value?.trim() || null;
    const phone = $("memberPhone")?.value?.trim() || null;
    const address = $("memberAddress")?.value?.trim() || null;

    if (!fullName) return alert("Please enter member full name.");

    const { error } = await supabase
      .from("members")
      .insert([{ fullName, email, phone, address, status: "Active" }]);

    if (error) return alert(error.message || "Failed to add member.");

    if ($("memberName")) $("memberName").value = "";
    if ($("memberEmail")) $("memberEmail").value = "";
    if ($("memberPhone")) $("memberPhone").value = "";
    if ($("memberAddress")) $("memberAddress").value = "";

    await loadMembers();
    await loadDashboard();
    await loadHome();
  }

  async function deleteMember(id) {
    requireAdmin();

    if (!confirm("Delete this member?")) return;

    const { error } = await supabase
      .from("members")
      .delete()
      .eq("member_id", id);

    if (error) return alert(error.message || "Delete failed.");

    await loadMembers();
    await loadDashboard();
    await loadHome();
  }

  // ==============================
  //  BORROWS
  // ==============================
  async function loadBorrows() {
    let data = null;

    // Try view if exists, otherwise fallback
    const tryView = await supabase
      .from("borrows_view")
      .select("*")
      .order("transaction_id", { ascending: false });

    if (!tryView.error) {
      data = tryView.data || [];
    } else {
      const { data: tx, error: e1 } = await supabase
        .from("borrow_transactions")
        .select("*")
        .order("transaction_id", { ascending: false });

      if (e1) return alert(e1.message || "Failed to load borrows.");

      const { data: members, error: e2 } = await supabase
        .from("members")
        .select("member_id, fullName");
      if (e2) return alert(e2.message || "Failed to load members (borrows).");

      const { data: books, error: e3 } = await supabase
        .from("books")
        .select("book_id, title");
      if (e3) return alert(e3.message || "Failed to load books (borrows).");

      const mMap = new Map((members || []).map((m) => [m.member_id, m.fullName]));
      const bMap = new Map((books || []).map((b) => [b.book_id, b.title]));

      data = (tx || []).map((x) => ({
        transaction_id: x.transaction_id,
        member_name: mMap.get(x.member_id) || "—",
        book_title: bMap.get(x.book_id) || "—",
        borrow_date: x.borrow_date,
        due_date: x.due_date,
        return_date: x.return_date,
        fine: x.fine,
      }));
    }

    const tbody = $("borrowsTbody");
    if (tbody) tbody.innerHTML = "";

    (data || []).forEach((x) => {
      if (!tbody) return;
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td>${esc(x.member_name)}</td>
        <td>${esc(x.book_title)}</td>
        <td>${esc(x.borrow_date)}</td>
        <td>${esc(x.due_date)}</td>
        <td>${esc(x.return_date ?? "—")}</td>
        <td>${esc(x.fine ?? 0)}</td>
      `;
      tbody.appendChild(tr);
    });

    const active = (data || []).filter((x) => x.return_date === null);
    const sel = $("returnBorrow");
    if (sel) {
      sel.innerHTML = active.length
        ? active.map((x) =>
            `<option value="${x.transaction_id}">${esc(`${x.book_title} — ${x.member_name}`)}</option>`
          ).join("")
        : `<option disabled selected>No active borrows</option>`;
    }
  }

  async function borrowBook() {
    const member_id = Number($("borrowMember")?.value);
    const book_id = Number($("borrowBook")?.value);
    const due_date = $("dueDate")?.value;

    if (!due_date) return alert("Please choose a due date.");

    const { error: e1 } = await supabase
      .from("borrow_transactions")
      .insert([{ member_id, book_id, due_date }]);
    if (e1) return alert(e1.message || "Borrow failed.");

    await loadBooks();
    await loadBorrows();
    await loadDashboard();
    await loadHome();
  }

  async function returnBook() {
    const transaction_id = Number($("returnBorrow")?.value);
    const fine = Number($("returnFine")?.value || 0);

    if (!transaction_id) return alert("No active borrow selected.");

    const today = new Date().toISOString().slice(0, 10);

    const { error: e2 } = await supabase
      .from("borrow_transactions")
      .update({ return_date: today, fine })
      .eq("transaction_id", transaction_id);
    if (e2) return alert(e2.message || "Return failed.");

    if ($("returnFine")) $("returnFine").value = "";

    await loadBooks();
    await loadBorrows();
    await loadDashboard();
    await loadHome();
  }

  // ==============================
  //  UI EVENTS
  // ==============================
  $("saveBookBtn")?.addEventListener("click", addBook);
  $("saveMemberBtn")?.addEventListener("click", addMember);
  $("borrowBtn")?.addEventListener("click", borrowBook);
  $("returnBtn")?.addEventListener("click", returnBook);

  $("booksSearch")?.addEventListener("input", renderBooksGrid);

  document.querySelectorAll(".chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      BOOKS_FILTER = chip.dataset.filter;
      renderBooksGrid();
    });
  });

  $("openAddBook")?.addEventListener("click", () => $("bookTitle")?.focus());

  // ==============================
  //  HELPERS
  // ==============================
  function esc(v) {
    return String(v ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  // expose functions used in onclick=""
  window.deleteBook = deleteBook;
  window.deleteMember = deleteMember;
  window.quickBorrow = quickBorrow;
  window.showBookDetails = showBookDetails;

  // ==============================
  //  BOOT
  // ==============================
  (async function init() {
    const d = new Date().toISOString().slice(0, 10);
    if ($("dueDate")) $("dueDate").value = d;

    supabase.auth.onAuthStateChange(async () => {
      await refreshAuthUI();
    });

    await refreshAuthUI();

    showView("home");
    await loadHome();
  })();

  console.log("✅ APP READY");
});
