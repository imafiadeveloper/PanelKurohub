// nav.js — Keeps /:owner prefix on all panel links (e.g. /kaaldino/dashboard)
(function () {
  const RESERVED = new Set([
    "", "login", "register", "dashboard", "server", "lib",
    "keys", "generate", "settings", "users", "referral",
    "admin", "api", "connect"
  ]);

  const parts = location.pathname.split("/").filter(Boolean);
  const first = (parts[0] || "").toLowerCase();
  const owner = first && !RESERVED.has(first) ? parts[0] : "";

  // Global helper for JS redirects (e.g. location.href = sxUrl('/dashboard'))
  window.sxOwner = owner;
  window.sxUrl = function (path) {
    if (!path || !path.startsWith("/") || path.startsWith("/api/") || path.startsWith("/connect")) {
      return path;
    }
    if (!owner) return path;
    if (path === "/") return "/" + owner;
    if (
      path.toLowerCase().startsWith("/" + owner.toLowerCase() + "/") ||
      path.toLowerCase() === "/" + owner.toLowerCase()
    ) {
      return path;
    }
    return "/" + owner + path;
  };

  function fixLinks() {
    if (!owner) return;
    document.querySelectorAll('a[href^="/"]').forEach((a) => {
      const href = a.getAttribute("href");
      if (!href || href.startsWith("//") || href.startsWith("/api") || href.startsWith("/connect")) return;
      a.setAttribute("href", window.sxUrl(href));
    });
  }

  // Click par bhi prefix safe rakho (dynamic links ke liye)
  document.addEventListener("click", function (e) {
    if (!owner) return;
    const a = e.target.closest('a[href^="/"]');
    if (!a) return;
    const href = a.getAttribute("href");
    if (!href || href.startsWith("//") || href.startsWith("/api") || href.startsWith("/connect")) return;
    const target = window.sxUrl(href);
    if (target !== href) {
      e.preventDefault();
      location.href = target;
    }
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", fixLinks);
  } else {
    fixLinks();
  }
})();
