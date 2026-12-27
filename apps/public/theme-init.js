/* Runs synchronously in <head> before CSS paint: applies the saved
   theme (auto/light/dark) and matching theme-color, no flash.
   Kept as an external file so the strict CSP (script-src 'self') holds. */
(function () {
  var saved = null;
  try { saved = localStorage.getItem("tp-theme"); } catch (e) { /* private mode */ }
  var theme = saved === "light" || saved === "dark" ? saved : "auto";
  document.documentElement.dataset.theme = theme;
  var light = theme === "light" ||
    (theme === "auto" && window.matchMedia("(prefers-color-scheme: light)").matches);
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", light ? "#fafafa" : "#050505");
})();
