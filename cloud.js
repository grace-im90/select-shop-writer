(function () {
  var src = (document.currentScript && document.currentScript.src) || "";
  var base = src ? src.replace(/\/[^\/]*$/, "") : "https://grace-im90.github.io/select-shop-writer";
  function writeScript(path) {
    document.write('<script src="' + path + '"><\/script>');
  }
  writeScript(base + "/cloud-core.js?v=36");
  writeScript(base + "/cloud-patches.js?v=6");
  if (/\/products(?:\/sold)?\/?$/.test(location.pathname)) {
    writeScript(base + "/products/storage.js?v=36");
  }
  if (/\/products\/?$/.test(location.pathname)) {
    writeScript(base + "/products/photo-cache.js?v=1");
    writeScript(base + "/products/management.js?v=36");
  }
})();

