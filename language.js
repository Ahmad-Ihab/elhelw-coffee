(() => {
  const key = "elhelw.language";
  const current = document.documentElement.lang;
  const other = current === "ar" ? "en" : "ar";
  function openLanguage(language) {
    const url = new URL(language === "en" ? "./index.en.html" : "./index.html", location.href);
    url.search = location.search;
    url.hash = location.hash;
    location.replace(url.href);
  }
  // Validation bubbles normally follow the device language. Match the selected app language.
  document.addEventListener("invalid", event => {
    const field = event.target;
    if (!field.validity || field.validity.customError) return;
    const state = field.validity;
    let message;
    if (state.valueMissing) message = ["أكمل هذا الحقل.", "Complete this field."];
    else if (state.typeMismatch && field.type === "email") message = ["أدخل بريدًا إلكترونيًا صحيحًا.", "Enter a valid email address."];
    else if (state.rangeUnderflow) message = ["أقل قيمة مسموح بها هي " + field.min, "Minimum value: " + field.min];
    else if (state.rangeOverflow) message = ["أكبر قيمة مسموح بها هي " + field.max, "Maximum value: " + field.max];
    else message = ["راجع القيمة المدخلة في هذا الحقل.", "Check the value in this field."];
    field.setCustomValidity(message[current === "en" ? 1 : 0]);
    const clear = () => {
      field.setCustomValidity("");
      field.removeEventListener("input", clear);
      field.removeEventListener("change", clear);
    };
    field.addEventListener("input", clear);
    field.addEventListener("change", clear);
  }, true);
  let saved;
  try { saved = localStorage.getItem(key); } catch {}
  if ((saved === "en" || saved === "ar") && saved !== current) {
    openLanguage(saved);
    return;
  }
  document.addEventListener("DOMContentLoaded", () => {
    const switcher = document.getElementById("language-switch");
    const dirty = new Set();
    document.addEventListener("input", event => {
      if (event.target.form && !["search", "password"].includes(event.target.type)) dirty.add(event.target.form);
    });
    document.addEventListener("submit", event => dirty.delete(event.target), true);
    switcher.textContent = other === "en" ? "English" : "العربية";
    switcher.lang = other;
    switcher.hidden = false;
    switcher.onclick = () => {
      const editing = [...dirty].some(form => form.isConnected && form.getClientRects().length);
      if (editing && !confirm(current === "ar" ? "تغيير اللغة هيفتح الصفحة من جديد. تتابع من غير حفظ التعديلات؟" : "Changing language reloads this page. Continue without saving your edits?")) return;
      try { localStorage.setItem(key, other); } catch {}
      openLanguage(other);
    };
    const plugin = window.Capacitor?.Plugins?.AppUpdater;
    if (window.Capacitor?.isNativePlatform?.() && plugin?.setLanguage) plugin.setLanguage({language:current}).catch(console.warn);
  });
})();
