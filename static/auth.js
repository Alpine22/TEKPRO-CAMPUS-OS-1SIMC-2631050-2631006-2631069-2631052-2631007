"use strict";

document.querySelectorAll(".pw-toggle").forEach((b) => b.addEventListener("click", () => {
  const input = b.previousElementSibling;
  const lihat = input.type === "password";
  input.type = lihat ? "text" : "password";
  b.textContent = lihat ? "Hide" : "Show";
  b.setAttribute("aria-label", lihat ? "Hide password" : "Show password");
}));

document.querySelectorAll("form[data-cek]").forEach((form) => {
  const pw = form.elements.password;
  const konf = form.elements.konfirmasi;
  const pesan = (nama) => form.querySelector(`[data-pesan="${nama}"]`);
  const tulis = (input, el, teks, jenis) => {
    el.textContent = teks;
    el.className = jenis === "salah" ? "field-error" : jenis === "ok" ? "field-hint ok" : "field-hint";
    input.closest(".field").classList.toggle("err", jenis === "salah");
  };
  const cekPw = (tegas) => {
    if (pw.value.length >= 8) tulis(pw, pesan("password"), "At least 8 characters. Looks good.", "ok");
    else tulis(pw, pesan("password"), "At least 8 characters.", tegas && pw.value ? "salah" : "");
    return pw.value.length >= 8;
  };
  const cekKonf = (tegas) => {
    if (!konf.value) { tulis(konf, pesan("konfirmasi"), tegas ? "Type the password again." : "", tegas ? "salah" : ""); return false; }
    if (konf.value === pw.value) { tulis(konf, pesan("konfirmasi"), "Passwords match.", "ok"); return true; }
    tulis(konf, pesan("konfirmasi"), "Passwords do not match yet.", tegas || konf.value.length >= pw.value.length ? "salah" : "");
    return false;
  };
  pw.addEventListener("input", () => { cekPw(false); if (konf.value) cekKonf(false); });
  konf.addEventListener("input", () => cekKonf(false));
  form.addEventListener("submit", (e) => {
    const okPw = cekPw(true);
    const okKonf = cekKonf(true);
    if (!okPw || !okKonf) {
      e.preventDefault();
      (okPw ? konf : pw).focus();
    }
  });
});

document.querySelectorAll("form").forEach((form) => form.addEventListener("submit", (e) => {
  if (e.defaultPrevented) return;
  const tombol = form.querySelector('button[type="submit"]');
  if (tombol) setTimeout(() => { tombol.disabled = true; }, 0);
}));
