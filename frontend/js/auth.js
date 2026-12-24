/* ==========================================================================
   Park-Smart — Authentication Page Controller
   Preserves all existing backend APIs, session cookies, CSRF & role redirects.
   ========================================================================== */
(() => {
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");
  const heading = document.getElementById("authHeading");
  const subtext = document.getElementById("authSubtext");
  const alertBox = document.getElementById("formAlert");
  const switchText = document.getElementById("switchText");
  const switchBtn = document.getElementById("switchBtn");

  let mode = window.location.pathname === "/register" ? "register" : "login";
  let submitting = false;

  const EYE_OPEN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
  const EYE_OFF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94"/><path d="M9.9 4.24A10.4 10.4 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19"/><line x1="2" y1="2" x2="22" y2="22"/></svg>`;

  function clearAlert() {
    alertBox.className = "form-alert";
    alertBox.textContent = "";
  }

  function showAlert(msg, type = "error") {
    alertBox.className = `form-alert ${type}`;
    alertBox.textContent = msg;
  }

  function setFieldError(inputId, errId, msg) {
    const inp = document.getElementById(inputId);
    const err = document.getElementById(errId);
    if (inp) {
      inp.classList.toggle("invalid", !!msg);
      if (!msg) inp.classList.remove("invalid");
    }
    if (err) {
      err.textContent = msg || "";
      err.classList.toggle("show", !!msg);
    }
  }

  function clearAllFieldErrors() {
    document.querySelectorAll(".field-error").forEach((el) => {
      el.textContent = "";
      el.classList.remove("show");
    });
    document.querySelectorAll(".input-box input").forEach((el) => {
      el.classList.remove("invalid");
    });
  }

  function applyMode(nextMode, pushHistory = true) {
    mode = nextMode;
    clearAlert();
    clearAllFieldErrors();

    const isReg = mode === "register";
    document.title = isReg ? "Create Account — Park-Smart" : "Sign In — Park-Smart";
    loginForm.classList.toggle("is-hidden", isReg);
    registerForm.classList.toggle("is-hidden", !isReg);

    heading.textContent = isReg ? "Create your account" : "Welcome back";
    subtext.textContent = isReg ? "Get started with Park-Smart." : "Sign in to manage your parking.";
    switchText.textContent = isReg ? "Already have an account?" : "Don't have an account?";
    switchBtn.textContent = isReg ? "Sign in" : "Create account";

    const wrap = document.querySelector(".form-wrap");
    if (wrap) {
      wrap.style.animation = "none";
      void wrap.offsetHeight;
      wrap.style.animation = "";
    }

    if (pushHistory) {
      history.replaceState({}, "", isReg ? "/register" : "/login");
    }
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
  }

  function isValidReg(raw) {
    const clean = raw.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    return clean.length >= 4 && clean.length <= 15 && /[A-Z]/.test(clean) && /[0-9]/.test(clean);
  }

  function setButtonLoading(btn, loading, idleHtml, loadingText) {
    btn.disabled = loading;
    btn.innerHTML = loading
      ? `<span class="btn-spinner" aria-hidden="true"></span><span>${loadingText}</span>`
      : idleHtml;
  }

  // Eye password toggles
  document.querySelectorAll(".eye-btn").forEach((btn) => {
    btn.innerHTML = EYE_OPEN;
    btn.addEventListener("click", () => {
      const target = document.getElementById(btn.dataset.target);
      if (!target) return;
      const reveal = target.type === "password";
      target.type = reveal ? "text" : "password";
      btn.innerHTML = reveal ? EYE_OFF : EYE_OPEN;
      btn.setAttribute("aria-label", reveal ? "Hide password" : "Show password");
    });
  });

  // Switch between login & register
  switchBtn.addEventListener("click", () => applyMode(mode === "login" ? "register" : "login"));

  // Collapsible optional details in registration
  const optToggle = document.getElementById("optToggle");
  const optPanel = document.getElementById("optPanel");
  optToggle?.addEventListener("click", () => {
    const open = optPanel.classList.toggle("open");
    optToggle.setAttribute("aria-expanded", String(open));
    optToggle.textContent = open ? "− Hide optional details" : "+ Add optional details";
  });

  // Real-time password strength indicator (matches backend rule: >=8 chars, letter + digit)
  const regPwd = document.getElementById("regPassword");
  const regConfirm = document.getElementById("regConfirm");
  const strengthWrap = document.getElementById("strengthWrap");
  const strengthLabel = document.getElementById("strengthLabel");
  const segs = [document.getElementById("seg1"), document.getElementById("seg2"), document.getElementById("seg3")];
  const matchOk = document.getElementById("regConfirmOk");

  function updateStrength() {
    const val = regPwd.value;
    if (!val) {
      strengthWrap.classList.remove("show");
      return;
    }
    strengthWrap.classList.add("show");
    const hasLetter = /[A-Za-z]/.test(val);
    const hasDigit = /[0-9]/.test(val);
    const hasSpecial = /[^A-Za-z0-9]/.test(val);
    let score = 0;
    if (val.length >= 8 && hasLetter && hasDigit) score = 2;
    else if (val.length >= 5) score = 1;
    if (score === 2 && (val.length >= 11 || hasSpecial)) score = 3;

    segs.forEach((s, i) => {
      s.className = "strength-seg";
      if (i < score) s.classList.add(score === 1 ? "weak" : score === 2 ? "medium" : "strong");
    });
    strengthLabel.textContent = score === 1 ? "Weak" : score === 2 ? "Good" : "Strong";
    strengthLabel.style.color = score === 1 ? "var(--error)" : score === 2 ? "var(--amber)" : "var(--success)";
    checkMatch();
  }

  function checkMatch() {
    const p1 = regPwd.value;
    const p2 = regConfirm.value;
    if (!p2) {
      setFieldError("regConfirm", "regConfirmErr", "");
      regConfirm.classList.remove("valid");
      matchOk.classList.remove("show");
      return;
    }
    if (p1 === p2) {
      setFieldError("regConfirm", "regConfirmErr", "");
      regConfirm.classList.add("valid");
      matchOk.classList.add("show");
    } else {
      regConfirm.classList.remove("valid");
      matchOk.classList.remove("show");
      setFieldError("regConfirm", "regConfirmErr", "Passwords do not match.");
    }
  }

  regPwd.addEventListener("input", () => {
    setFieldError("regPassword", "regPasswordErr", "");
    updateStrength();
  });
  regConfirm.addEventListener("input", checkMatch);

  // Clear inline errors as user types
  [["loginEmail", "loginEmailErr"], ["loginPassword", "loginPasswordErr"], ["regName", "regNameErr"], ["regEmail", "regEmailErr"], ["regVeh", "regVehErr"]].forEach(([inpId, errId]) => {
    document.getElementById(inpId)?.addEventListener("input", () => setFieldError(inpId, errId, ""));
  });

  // Login submit
  const loginIdleHtml = `<span>Sign In</span><svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`;
  loginForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submitting) return;
    clearAlert();
    clearAllFieldErrors();

    const email = document.getElementById("loginEmail").value.trim();
    const password = document.getElementById("loginPassword").value;
    let valid = true;
    if (!isValidEmail(email)) {
      setFieldError("loginEmail", "loginEmailErr", "Enter a valid email address.");
      valid = false;
    }
    if (!password) {
      setFieldError("loginPassword", "loginPasswordErr", "Enter your password.");
      valid = false;
    }
    if (!valid) return;

    const btn = document.getElementById("loginSubmit");
    submitting = true;
    setButtonLoading(btn, true, loginIdleHtml, "Signing in…");

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          rememberMe: document.getElementById("rememberMe").checked,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 429) {
          showAlert("Too many failed attempts. Please wait a few minutes before trying again.");
        } else {
          showAlert(data.error || "Invalid email or password.");
        }
        return;
      }
      if (data.csrfToken) sessionStorage.setItem("ps_csrf", data.csrfToken);
      window.location.href = data.redirect || "/user/dashboard";
    } catch (_) {
      showAlert("Unable to reach the server. Please try again.");
    } finally {
      submitting = false;
      setButtonLoading(btn, false, loginIdleHtml, "");
    }
  });

  // Register submit
  const regIdleHtml = `<span>Create Account</span><svg class="arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/></svg>`;
  registerForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submitting) return;
    clearAlert();
    clearAllFieldErrors();

    const fullName = document.getElementById("regName").value.trim();
    const email = document.getElementById("regEmail").value.trim();
    const password = regPwd.value;
    const confirmPassword = regConfirm.value;
    const phone = document.getElementById("regPhone").value.trim();
    const vehicleRegistration = document.getElementById("regVeh").value.trim();

    let valid = true;
    if (fullName.length < 2) {
      setFieldError("regName", "regNameErr", "Please enter your full name.");
      valid = false;
    }
    if (!isValidEmail(email)) {
      setFieldError("regEmail", "regEmailErr", "Enter a valid email address.");
      valid = false;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setFieldError("regPassword", "regPasswordErr", "Use at least 8 characters with a letter and a number.");
      valid = false;
    }
    if (password !== confirmPassword) {
      setFieldError("regConfirm", "regConfirmErr", "Passwords do not match.");
      valid = false;
    }
    if (vehicleRegistration && !isValidReg(vehicleRegistration)) {
      if (!optPanel.classList.contains("open")) {
        optPanel.classList.add("open");
        optToggle.textContent = "− Hide optional details";
      }
      setFieldError("regVeh", "regVehErr", "Please enter a valid vehicle registration number.");
      valid = false;
    }
    if (!valid) return;

    const btn = document.getElementById("regSubmit");
    submitting = true;
    setButtonLoading(btn, true, regIdleHtml, "Creating account…");

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          vehicleRegistration,
          password,
          confirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showAlert(data.error || "Could not create your account. Please check your details.");
        return;
      }
      registerForm.reset();
      strengthWrap.classList.remove("show");
      matchOk.classList.remove("show");
      regConfirm.classList.remove("valid");
      applyMode("login");
      document.getElementById("loginEmail").value = email;
      showAlert("Account created successfully. Sign in to continue.", "success");
    } catch (_) {
      showAlert("Unable to reach the server. Please try again.");
    } finally {
      submitting = false;
      setButtonLoading(btn, false, regIdleHtml, "");
    }
  });

  // Initial mode + redirect if already authenticated
  applyMode(mode, false);

  fetch("/api/auth/me", { credentials: "same-origin" })
    .then((r) => (r.ok ? r.json() : null))
    .then((d) => {
      if (d && d.ok && d.session) {
        sessionStorage.setItem("ps_csrf", d.session.csrfToken || "");
        window.location.href = d.session.role === "ADMIN" ? "/admin/dashboard" : "/user/dashboard";
      }
    })
    .catch(() => {});
})();
