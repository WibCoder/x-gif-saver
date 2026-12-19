/** Show the extension version from the manifest in the toolbar popup. */
const versionEl = document.getElementById('version');
try {
  const version = chrome.runtime.getManifest().version;
  if (versionEl && version) versionEl.textContent = `v${version}`;
} catch {
  // Keep the static fallback text when the popup HTML is opened outside an extension.
}
