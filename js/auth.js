import { supabase } from "./supabase.js";

const loginPage = "./login.html";
const galleryPage = "./gallery.html";
const deployedAppBaseUrl = "https://model-minds.github.io/File-System/";
const googleOAuthButtons = document.querySelectorAll("[data-google-oauth]");
const currentPage = window.location.pathname.split("/").pop().toLowerCase();
const isAuthPage = currentPage === "login.html" || currentPage === "signup.html";

function redirect(path) {
  window.location.replace(path);
}

function showMessage(message, isError) {
  const messageElement = document.querySelector("[data-auth-message]");
  if (!messageElement) {
    window.alert(message);
    return;
  }

  messageElement.textContent = message;
  messageElement.classList.toggle("is-error", Boolean(isError));
  messageElement.classList.toggle("is-success", !isError);
}

function setLoading(button, isLoading, loadingText, defaultText) {
  button.disabled = isLoading;
  const label = button.querySelector("[data-button-label]");
  if (label) {
    label.textContent = isLoading ? loadingText : defaultText;
  } else {
    button.textContent = isLoading ? loadingText : defaultText;
  }
  button.setAttribute("aria-busy", String(isLoading));
}

function getCredentials(form) {
  const formData = new FormData(form);
  return {
    email: String(formData.get("email") || "").trim(),
    password: String(formData.get("password") || ""),
  };
}

async function submitSignup(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const { email, password } = getCredentials(form);
  const confirmPassword = String(new FormData(form).get("confirmPassword") || "");

  if (!email || !password || !confirmPassword) {
    showMessage("Enter your email and complete all password fields.", true);
    return;
  }
  if (password !== confirmPassword) {
    showMessage("The passwords do not match.", true);
    return;
  }

  showMessage("", false);
  setLoading(button, true, "Creating account…", "Create account");
  try {
    const emailRedirectTo = new URL(loginPage, window.location.href).href;
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo },
    });

    if (error) {
      showMessage(error.message, true);
      return;
    }

    if (data.session) {
      redirect(galleryPage);
      return;
    }

    showMessage("Account created. Check your email to confirm your address, then log in.", false);
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "Could not create your account. Please try again.", true);
  } finally {
    setLoading(button, false, "Creating account…", "Create account");
  }
}

async function submitLogin(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const { email, password } = getCredentials(form);

  if (!email || !password) {
    showMessage("Enter your email and password.", true);
    return;
  }

  showMessage("", false);
  setLoading(button, true, "Logging in…", "Log in");
  try {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      showMessage(error.message, true);
      return;
    }
    redirect(galleryPage);
  } catch (error) {
    showMessage(error instanceof Error ? error.message : "Could not log in. Please try again.", true);
  } finally {
    setLoading(button, false, "Logging in…", "Log in");
  }
}

let googleOAuthPending = false;

async function startGoogleOAuth() {
  if (googleOAuthPending) {
    return;
  }

  googleOAuthPending = true;
  googleOAuthButtons.forEach((button) => {
    button.disabled = true;
    button.setAttribute("aria-busy", "true");
    const label = button.querySelector("[data-google-button-label]");
    if (label) {
      label.textContent = "Connecting to Google…";
    }
  });
  showMessage("", false);

  try {
    const redirectTo = new URL(galleryPage, deployedAppBaseUrl).href;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo },
    });

    if (error) {
      throw error;
    }
  } catch (error) {
    console.error("Could not start Google OAuth sign-in:", error);
    showMessage(
      error instanceof Error ? error.message : "Could not start Google sign-in. Please try again.",
      true,
    );
    googleOAuthPending = false;
    googleOAuthButtons.forEach((button) => {
      button.disabled = false;
      button.removeAttribute("aria-busy");
      const label = button.querySelector("[data-google-button-label]");
      if (label) {
        label.textContent = "Continue with Google";
      }
    });
  }
}

export async function logout() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw error;
  }
  redirect(loginPage);
}

document.querySelector("#signup-form")?.addEventListener("submit", submitSignup);
document.querySelector("#login-form")?.addEventListener("submit", submitLogin);
googleOAuthButtons.forEach((button) => {
  button.addEventListener("click", startGoogleOAuth);
});

document.querySelectorAll("[data-auth-logout]").forEach((button) => {
  button.addEventListener("click", async () => {
    try {
      await logout();
    } catch (error) {
      showMessage(error instanceof Error ? error.message : "Could not log out. Please try again.", true);
    }
  });
});

document.querySelectorAll("[data-password-toggle]").forEach((button) => {
  const passwordInput = document.getElementById(button.dataset.passwordToggle);
  if (!passwordInput) {
    return;
  }

  button.addEventListener("click", () => {
    const showPassword = passwordInput.type === "password";
    passwordInput.type = showPassword ? "text" : "password";
    button.setAttribute("aria-label", showPassword ? "Hide password" : "Show password");
    button.setAttribute("aria-pressed", String(showPassword));
  });
});

const signupPassword = document.querySelector("#signup-form #password");
const signupConfirmation = document.querySelector("#signup-form #confirm-password");
const passwordFeedback = document.querySelector("#password-feedback");
const confirmationFeedback = document.querySelector("#confirm-feedback");

function updateSignupFeedback() {
  if (!signupPassword || !signupConfirmation || !passwordFeedback || !confirmationFeedback) {
    return;
  }

  const password = signupPassword.value;
  const confirmation = signupConfirmation.value;

  passwordFeedback.textContent = password.length >= 8
    ? "Good length. Longer passwords are harder to guess."
    : "Aim for at least 8 characters.";
  passwordFeedback.classList.toggle("is-success", password.length >= 8);

  if (!confirmation) {
    confirmationFeedback.textContent = "";
    confirmationFeedback.classList.remove("is-error", "is-success");
    return;
  }

  const matches = password === confirmation;
  confirmationFeedback.textContent = matches ? "Passwords match." : "Passwords do not match yet.";
  confirmationFeedback.classList.toggle("is-error", !matches);
  confirmationFeedback.classList.toggle("is-success", matches);
}

signupPassword?.addEventListener("input", updateSignupFeedback);
signupConfirmation?.addEventListener("input", updateSignupFeedback);

supabase.auth.onAuthStateChange((_event, session) => {
  if (session && isAuthPage) {
    redirect(galleryPage);
  } else if (!session && !isAuthPage) {
    redirect(loginPage);
  }
});
