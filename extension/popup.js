(() => {
  // src/popup/index.js
  var versionEl = document.getElementById("version");
  try {
    const version = chrome.runtime.getManifest().version;
    if (versionEl && version) versionEl.textContent = `v${version}`;
  } catch {
  }
})();
